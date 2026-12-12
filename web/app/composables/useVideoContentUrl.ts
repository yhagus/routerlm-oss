import { videoContentPath, videoContentUrl } from '~/lib/playgroundVideo';
import { workspaceUserIdOf } from '~/lib/workspaceScope';

export type VideoContentSource =
  | { kind: 'loading' }
  | { kind: 'ready'; url: string }
  | { kind: 'failed' };

export function useVideoContentUrl(
  videoId: MaybeRefOrGetter<string>,
): ComputedRef<VideoContentSource> {
  const route = useRoute();
  const { $dashboardApi } = useNuxtApp();
  const source = shallowRef<VideoContentSource>({ kind: 'loading' });

  watch(
    () => toValue(videoId),
    (id) => {
      if (workspaceUserIdOf(route) === undefined) {
        source.value = { kind: 'ready', url: videoContentUrl(id) };
        return;
      }
      const request = new AbortController();
      let objectUrl: string | undefined;
      onWatcherCleanup(() => {
        request.abort();
        if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl);
      });
      source.value = { kind: 'loading' };
      $dashboardApi<Blob, 'blob'>(videoContentPath(id), {
        responseType: 'blob',
        signal: request.signal,
      }).then(
        (video) => {
          objectUrl = URL.createObjectURL(video);
          source.value = { kind: 'ready', url: objectUrl };
        },
        () => {
          if (!request.signal.aborted) source.value = { kind: 'failed' };
        },
      );
    },
    { immediate: true },
  );

  return computed(() => source.value);
}
