import { type EffortResolution, resolveAttemptEffort } from '@/inference/models/reasoning-effort';
import { randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { ModelAllowanceLimits } from '@/api-keys/models/api-key';
import { CLIENT_PROTOCOL_KINDS, type ModelKind } from '@/db/schemas';
import { quirksSentThrough } from '@/libs/models/provider-protocols';
import {
  type SnapshotModel,
  type SnapshotUpstreamModel,
  validQuirksOf,
} from '@/snapshot/models/snapshot';
import type { ClientConnection } from '@/libs/models/client-connection';
import { SnapshotService } from '@/snapshot/providers/snapshot.service';
import {
  type ProviderAccountCredential,
  promptCacheKeyHeadersOf,
} from '@/upstream/models/provider-account-credential';
import type { UsageJob } from '@/usage/models/usage-job';
import { BackgroundWork } from '@/libs/providers/background-work';
import { ResponseCache } from '@/response-cache/providers/response-cache';
import {
  isLookupSkipped,
  type ResponseCacheOutcome,
  type ResponseCacheQuestion,
  responseCacheQuestionOf,
} from '@/response-cache/models/response-cache-question';
import { UsageProducer } from '@/usage/jobs/usage.producer';
import {
  AttemptFailedError,
  ClientCancelledError,
  gatewayErrorFor,
} from '@/inference/models/attempt-failure';
import {
  DEFAULT_CACHE_MARKER_LIMIT,
  withAutomaticCacheBreakpoints,
} from '@/inference/models/automatic-cache-breakpoints';
import {
  assertKindServedHere,
  clientModelTargetOf,
  workspaceOwnerOf,
  type Destination,
  probeDestination,
  upstreamModelServedHere,
} from '@/inference/models/destination';
import {
  type HeldSlot,
  SlotWait,
  SlotWaitAbandonedError,
} from '@/inference/models/concurrency-slot';
import { GatewayError } from '@/inference/models/gateway-error';
import type { InferenceRequest } from '@/inference/models/internal-format';
import {
  applyParameterPolicy,
  effectiveParameterPolicy,
} from '@/inference/models/parameter-policy';
import { conversationFingerprintOf } from '@/inference/models/conversation-fingerprint';
import { promptCacheKey } from '@/inference/models/prompt-cache-key';
import { encodedFor, failedRequestUsage, requestOwnerOf } from '@/inference/models/request-usage';
import type {
  ClientProtocolConverter,
  ClientStreamWriter,
  ResponseContext,
} from '@/inference/protocols/client-protocol-converter';
import type { UpstreamProtocolConverter } from '@/inference/protocols/upstream-protocol-converter';
import {
  UPSTREAM_PROTOCOL_CONVERTERS,
  upstreamAuthHeaders,
} from '@/inference/protocols/converters';
import {
  type AttemptTarget,
  canServe,
  capableRoutes,
  routePathsOf,
  UPSTREAM_PROTOCOL_SPOKEN_BY_CLIENT,
} from '@/inference/models/route-selection';
import { type CallableEndpoint, callableEndpointOf } from '@/inference/models/callable-endpoint';
import { AttemptRunner } from '@/inference/providers/attempt-runner';
import { CallerLimits } from '@/inference/providers/caller-limits';
import {
  DEFAULT_TIMEOUTS,
  type UpstreamCall,
  UpstreamClient,
  type UpstreamStream,
  totalTimeoutMsOf,
} from '@/inference/providers/upstream-client';
import { serviceTierSentTo } from '@/inference/models/service-tier';
import { forwardedClientHeadersOf } from '@/inference/providers/forwarded-client-headers';
import { GATEWAY_USER_AGENT } from '@/libs/models/gateway-version';
import { UsageMeter } from '@/inference/models/usage-meter';
import type {
  InferenceCaller,
  InferenceResult,
  RunInferenceTarget,
} from '@/inference/models/inference';
import { RunInferenceCommand } from '@/inference/commands/impl/run-inference.command';

interface AttemptOptions {
  effort: EffortResolution;
  destination: Destination;
  cacheKey: string;
  clientSignal: AbortSignal;
  clientHeaders: IncomingHttpHeaders;
  meter: UsageMeter;
  providerAccountSlot: HeldSlot;
}

type AttemptEndpoint = CallableEndpoint<UpstreamProtocolConverter>;

type ResponseCacheUse =
  | { kind: 'ineligible' }
  | { kind: 'eligible'; question: ResponseCacheQuestion; isLookupSkipped: boolean };

const INELIGIBLE: ResponseCacheUse = { kind: 'ineligible' };

type AttemptResult =
  | { kind: 'response'; body: unknown }
  | {
      kind: 'stream';
      upstream: UpstreamStream;
      writer: ClientStreamWriter;
      target: AttemptTarget;
      providerAccountSlot: HeldSlot;
    };

const HTTP_OK = 200;

@CommandHandler(RunInferenceCommand)
export class RunInferenceHandler implements ICommandHandler<RunInferenceCommand> {
  constructor(
    private readonly snapshot: SnapshotService,
    private readonly upstream: UpstreamClient,
    private readonly attempts: AttemptRunner,
    private readonly usage: UsageProducer,
    private readonly callerLimits: CallerLimits,
    private readonly responseCache: ResponseCache,
    private readonly background: BackgroundWork,
  ) {}

  async execute({
    converter,
    body,
    caller,
    connection,
    onUsage,
    target,
  }: RunInferenceCommand): Promise<InferenceResult> {
    const meter = new UsageMeter(
      requestOwnerOf(caller),
      converter.protocol,
      connection.requestBytes,
      connection.sender,
    );
    meter.requestReceived(connection.requestHeaders, body, this.snapshot.current.capturesPrompts);
    const record = (job: UsageJob): void => {
      this.usage.enqueue(job);
      onUsage(job);
    };
    const wait = new SlotWait(connection.signal, meter);
    let heldSlots: HeldSlot[] = [];
    let allowance: ModelAllowanceLimits | null = null;
    const releaseSlots = (): void => {
      for (const slot of heldSlots) {
        slot.release();
      }
    };
    try {
      await this.callerLimits.assertWithinCapSpendLimit(caller);
      const clientRequest = converter.parseRequest(body);
      meter.requestParsed(clientRequest.stream !== null);
      meter.toolsDefined(clientRequest.tools.length);
      const destination = this.resolve(target, clientRequest, converter, caller, meter);
      allowance = await this.callerLimits.admitForResolvedModel(caller, destination.model, meter);
      await this.callerLimits.assertWithinRequestRate(caller);
      const cacheUse = responseCacheUseOf(
        target,
        caller,
        converter,
        clientRequest,
        destination,
        connection,
      );
      const cached =
        cacheUse.kind === 'eligible' && !cacheUse.isLookupSkipped
          ? await this.responseCache.lookup(cacheUse.question)
          : null;
      if (cached) {
        meter.answeredFromResponseCache(cached);
        const json = encodedFor(meter, cached.body);
        record(meter.finish(HTTP_OK, false));
        return { kind: 'response', json, responseCache: 'hit' };
      }
      heldSlots = await this.callerLimits.waitForSlots(caller, allowance, wait);
      const result = await this.serve(
        converter,
        clientRequest,
        destination,
        caller,
        connection,
        meter,
        wait,
      );
      if (result.kind === 'stream') {
        return {
          kind: 'stream',
          chunks: this.relayStream(result, converter, meter, connection.signal, (job) => {
            record(job);
            releaseSlots();
          }),
        };
      }
      const text = JSON.stringify(result.body);
      const json = encodedFor(meter, text);
      const job = meter.finish(HTTP_OK, false);
      record(job);
      releaseSlots();
      if (cacheUse.kind === 'ineligible') {
        return { kind: 'response', json, responseCache: null };
      }
      this.background.run(
        this.responseCache.keep(
          cacheUse.question,
          {
            body: text,
            usage: job.usage,
            finishReason: job.finishReason,
            toolCallCount: job.toolCallCount,
          },
          this.snapshot.current.responseCacheTtlSeconds,
        ),
      );
      return { kind: 'response', json, responseCache: outcomeOf(cacheUse) };
    } catch (error) {
      releaseSlots();
      if (!(error instanceof SlotWaitAbandonedError)) {
        record(failedRequestUsage(meter, (failure) => converter.writeError(failure), error));
      }
      throw error;
    }
  }

  private async serve(
    converter: ClientProtocolConverter,
    clientRequest: InferenceRequest,
    destination: Destination,
    caller: InferenceCaller,
    connection: ClientConnection,
    meter: UsageMeter,
    wait: SlotWait,
  ): Promise<AttemptResult> {
    const context: ResponseContext = {
      requestId: randomUUID().replaceAll('-', ''),
      modelName: destination.name,
      createdAt: new Date(),
    };
    const owner = requestOwnerOf(caller);
    const conversationFingerprint = conversationFingerprintOf(clientRequest);
    const cacheKey = promptCacheKey(owner, destination.id, conversationFingerprint);

    const preferredProtocol =
      destination.kind === 'probe'
        ? undefined
        : UPSTREAM_PROTOCOL_SPOKEN_BY_CLIENT[converter.protocol];
    return await this.attempts.answer(
      destination,
      owner,
      conversationFingerprint,
      meter,
      wait,
      (target) => {
        const endpoint = callableEndpointOf(
          target.upstreamModel,
          UPSTREAM_PROTOCOL_CONVERTERS,
          preferredProtocol,
        );
        const effort = upstreamRequestFor(clientRequest, destination, target, endpoint);
        const { request } = effort;
        return {
          upstreamProtocol: endpoint.protocol,
          sentServiceTier: serviceTierSentTo(
            request.serviceTier,
            target.upstreamModel,
            endpoint.protocol,
          ),
          send: (credential, providerAccountSlot) =>
            this.attempt(converter, request, context, target, endpoint, credential, {
              providerAccountSlot,
              effort,
              cacheKey,
              clientSignal: connection.signal,
              clientHeaders: connection.requestHeaders,
              destination,
              meter,
            }),
        };
      },
    );
  }

  private resolve(
    inferenceTarget: RunInferenceTarget,
    clientRequest: InferenceRequest,
    converter: ClientProtocolConverter,
    caller: InferenceCaller,
    meter: UsageMeter,
  ): Destination {
    const kind = CLIENT_PROTOCOL_KINDS[converter.protocol];
    switch (inferenceTarget.kind) {
      case 'named-model':
        return this.resolveNamedModel(clientRequest, kind, caller, meter);
      case 'upstream-model':
        return this.resolveUpstreamModel(
          inferenceTarget.upstreamModelId,
          kind,
          clientRequest,
          caller,
        );
      case 'probe':
        return probeDestination(
          this.snapshot.current,
          inferenceTarget,
          kind,
          workspaceOwnerOf(caller),
        );
    }
  }

  private resolveNamedModel(
    clientRequest: InferenceRequest,
    kind: ModelKind,
    caller: InferenceCaller,
    meter: UsageMeter,
  ): Destination {
    meter.modelRequested(clientRequest.model);
    const target = clientModelTargetOf(this.snapshot.current, clientRequest.model, caller);
    if (target.kind === 'upstream-model') {
      return this.resolveUpstreamModel(target.upstreamModel.id, kind, clientRequest, caller);
    }
    const { model } = target;
    meter.modelResolved(model.id, model.name);
    assertKindServedHere(`Model "${model.name}"`, model.kind, kind);
    const routes = capableRoutes(model, applyParameterPolicy(clientRequest, model.parameterPolicy));
    if (routes.length === 0) {
      throw new GatewayError(
        'no_capable_route',
        `No Route of the Model "${model.name}" supports what this request needs`,
        'client',
      );
    }
    const eligible = routes.filter(
      ({ upstreamModel, parameterPolicyOverride }) =>
        !upstreamModel.reasoning ||
        resolveAttemptEffort(
          clientRequest,
          effectiveParameterPolicy(model.parameterPolicy, parameterPolicyOverride),
          upstreamModel.reasoning,
        ) !== null,
    );
    if (eligible.length === 0) {
      throw new GatewayError(
        'no_capable_route',
        `No Route of the Model "${model.name}" supports a reasoning effort within the configured Cap`,
        'client',
      );
    }
    return {
      kind: 'fallback',
      model,
      id: model.id,
      name: model.name,
      persona: Object.hasOwn(model.personaPrefixes, clientRequest.model)
        ? model.personaPrefixes[clientRequest.model]
        : [],
      paths: routePathsOf(model, eligible),
    };
  }

  private resolveUpstreamModel(
    upstreamModelRowId: string,
    kind: ModelKind,
    clientRequest: InferenceRequest,
    caller: InferenceCaller,
  ): Destination {
    const upstreamModel = upstreamModelServedHere(
      this.snapshot.current,
      upstreamModelRowId,
      kind,
      workspaceOwnerOf(caller),
    );
    if (!canServe(upstreamModel, clientRequest)) {
      throw new GatewayError(
        'no_capable_route',
        `The Upstream Model "${upstreamModel.upstreamModelId}" does not support what this request needs`,
        'client',
      );
    }
    return {
      kind: 'fallback',
      model: null,
      id: upstreamModel.id,
      name: upstreamModel.upstreamModelId,
      paths: [{ route: null, upstreamModel, ownerUserId: workspaceOwnerOf(caller) }],
    };
  }

  private async attempt(
    converter: ClientProtocolConverter,
    request: InferenceRequest,
    context: ResponseContext,
    target: AttemptTarget,
    endpoint: AttemptEndpoint,
    credential: ProviderAccountCredential,
    options: AttemptOptions,
  ): Promise<AttemptResult> {
    const { meter, providerAccountSlot } = options;
    const call = this.upstreamCallFor(request, target, endpoint, credential, options);
    if (!request.stream) {
      const { response, upstreamStatus, upstreamRequestId } = await this.upstream.complete(call);
      providerAccountSlot.release();
      meter.attemptAnswered(upstreamStatus, upstreamRequestId);
      meter.responseReceived(response);
      meter.attemptSucceeded();
      return { kind: 'response', body: converter.writeResponse(response, request, context) };
    }
    const upstream = await this.upstream.openStream(call);
    meter.attemptAnswered(upstream.upstreamStatus, upstream.upstreamRequestId);
    return {
      kind: 'stream',
      upstream,
      writer: converter.startStream(request, context),
      target,
      providerAccountSlot,
    };
  }

  private upstreamCallFor(
    request: InferenceRequest,
    { route, upstreamModel }: AttemptTarget,
    endpoint: AttemptEndpoint,
    credential: ProviderAccountCredential,
    { destination, cacheKey, clientSignal, clientHeaders, meter, effort }: AttemptOptions,
  ): UpstreamCall {
    const { provider } = upstreamModel;
    const limits = route ?? upstreamModel;
    const quirks = quirksSentThrough(endpoint.protocol, validQuirksOf(provider));
    const sentServiceTier = serviceTierSentTo(
      request.serviceTier,
      upstreamModel,
      endpoint.protocol,
    );
    return {
      providerSlug: provider.slug,
      converter: endpoint.adapter,
      request,
      target: {
        baseUrl: endpoint.baseUrl,
        upstreamModelId: upstreamModel.upstreamModelId,
        quirks,
        maxOutputTokens: upstreamModel.maxOutputTokens ?? undefined,
        promptCacheKey: cacheKey,
        ...(sentServiceTier && { serviceTierValue: sentServiceTier.wireValue }),
      },
      gatewayUserAgent: this.snapshot.current.identifiesGatewayUpstream ? GATEWAY_USER_AGENT : '',
      authHeaders: {
        ...credential.identityHeaders,
        ...promptCacheKeyHeadersOf(credential, cacheKey),
        ...upstreamAuthHeaders(provider.authStyle, credential.secret),
      },
      forwardedHeaders: forwardedClientHeadersOf(quirks, clientHeaders),
      timeouts: {
        connectMs: limits.connectTimeoutMs ?? DEFAULT_TIMEOUTS.connectMs,
        firstTokenMs: limits.firstTokenTimeoutMs ?? DEFAULT_TIMEOUTS.firstTokenMs,
        totalMs: totalTimeoutMsOf(destination, limits),
      },
      clientSignal,
      onRequestWritten: (sentParameters) =>
        meter.parametersSent({
          ...sentParameters,
          requestedReasoningEffort: effort.requestedReasoningEffort,
          reasoningEffortReason:
            effort.reasoningEffortReason ??
            (sentParameters.reasoningEffort !== effort.requestedReasoningEffort
              ? 'provider-translation'
              : null),
        }),
    };
  }

  private async *relayStream(
    { upstream, writer, target, providerAccountSlot }: Extract<AttemptResult, { kind: 'stream' }>,
    converter: ClientProtocolConverter,
    meter: UsageMeter,
    clientSignal: AbortSignal,
    record: (job: UsageJob) => void,
  ): AsyncIterable<Uint8Array> {
    let text = '';
    try {
      try {
        text = writer.start();
        for (let batch = await upstream.nextBatch(); batch; batch = await upstream.nextBatch()) {
          for (const event of batch) {
            meter.streamEventRelayed(event);
            text += writer.write(event);
          }
          if (text !== '') {
            yield encodedFor(meter, text);
            text = '';
          }
        }
        meter.attemptSucceeded();
        text += writer.end();
      } catch (error) {
        if (error instanceof ClientCancelledError) {
          return;
        }
        if (error instanceof GatewayError) {
          meter.attemptInterrupted();
          meter.failedWith(error);
          text += converter.writeStreamError(error);
          yield encodedFor(meter, text);
          return;
        }
        if (!(error instanceof AttemptFailedError)) {
          throw error;
        }
        meter.attemptFailed(error);
        await this.attempts.afterFailedAttempt(error, target);
        const gatewayError = gatewayErrorFor(error);
        meter.failedWith(gatewayError);
        text += converter.writeStreamError(gatewayError);
      }
      if (text !== '') {
        yield encodedFor(meter, text);
      }
    } finally {
      upstream.close();
      providerAccountSlot.release();
      record(meter.finish(HTTP_OK, clientSignal.aborted));
    }
  }
}

function upstreamRequestFor(
  clientRequest: InferenceRequest,
  { model, persona }: Destination,
  { route, upstreamModel }: AttemptTarget,
  endpoint: AttemptEndpoint,
): EffortResolution {
  const policy = model
    ? effectiveParameterPolicy(model.parameterPolicy, route?.parameterPolicyOverride ?? null)
    : {};
  const resolved = resolveAttemptEffort(clientRequest, policy, upstreamModel.reasoning);
  if (!resolved) {
    throw new GatewayError(
      'no_capable_route',
      'No supported reasoning effort within the configured Cap',
      'client',
    );
  }
  if (model) {
    resolved.request = withCacheBreakpointsFor(
      model,
      upstreamModel,
      endpoint,
      withPersona(resolved.request, persona),
    );
  }
  return resolved;
}

function withPersona(request: InferenceRequest, persona?: string[]): InferenceRequest {
  if (!persona?.length) return request;
  return {
    ...request,
    system: [...persona.map((text) => ({ type: 'text' as const, text })), ...request.system],
  };
}

function withCacheBreakpointsFor(
  model: SnapshotModel,
  upstreamModel: SnapshotUpstreamModel,
  endpoint: AttemptEndpoint,
  request: InferenceRequest,
): InferenceRequest {
  if (!model.hasAutomaticCacheBreakpoints || endpoint.protocol !== 'anthropic-messages') {
    return request;
  }
  const { cacheMarkerLimit } = validQuirksOf(upstreamModel.provider);
  return withAutomaticCacheBreakpoints(request, cacheMarkerLimit ?? DEFAULT_CACHE_MARKER_LIMIT);
}

function responseCacheUseOf(
  target: RunInferenceTarget,
  caller: InferenceCaller,
  converter: ClientProtocolConverter,
  clientRequest: InferenceRequest,
  destination: Destination,
  connection: ClientConnection,
): ResponseCacheUse {
  if (
    target.kind !== 'named-model' ||
    caller.kind !== 'api-key' ||
    !caller.principal.hasResponseCache ||
    CLIENT_PROTOCOL_KINDS[converter.protocol] !== 'chat' ||
    clientRequest.stream !== null
  ) {
    return INELIGIBLE;
  }
  const question = responseCacheQuestionOf({
    clientProtocol: converter.protocol,
    apiKeyId: caller.principal.apiKeyId,
    modelId: destination.id,
    modelName: destination.name,
    request: destination.model
      ? withPersona(
          applyParameterPolicy(clientRequest, destination.model.parameterPolicy),
          destination.persona,
        )
      : clientRequest,
  });
  return {
    kind: 'eligible',
    question,
    isLookupSkipped: isLookupSkipped(connection.requestHeaders),
  };
}

function outcomeOf(
  cacheUse: Extract<ResponseCacheUse, { kind: 'eligible' }>,
): ResponseCacheOutcome {
  return cacheUse.isLookupSkipped ? 'bypass' : 'miss';
}
