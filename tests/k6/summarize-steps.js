import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const results = join(dirname(fileURLToPath(import.meta.url)), 'results');
const [topology, engine, chatNodeCpus, ...steps] = process.argv.slice(2);
const chatNode = engine === 'rust' ? 'chat-engine' : 'backend';
const cpuLimit = Number(chatNodeCpus) * 100;

function usage(statsPath) {
  const samples = [];
  if (existsSync(statsPath)) {
    for (const line of readFileSync(statsPath, 'utf8').split('\n')) {
      const match = /^(\S+) cpu=([\d.]+)% mem=([\d.]+)(MiB|GiB)/.exec(line);
      if (!match || !match[1].includes(chatNode)) continue;
      samples.push({
        cpu: Number(match[2]),
        mem: Number(match[3]) * (match[4] === 'GiB' ? 1024 : 1),
      });
    }
  }
  const busy = samples.filter((sample) => sample.cpu >= 1);
  const average = busy.length ? busy.reduce((sum, s) => sum + s.cpu, 0) / busy.length : 0;
  return {
    averageCpu: average,
    peakCpu: Math.max(0, ...samples.map((s) => s.cpu)),
    peakMem: Math.max(0, ...samples.map((s) => s.mem)),
  };
}

const ms = (value) => (value === undefined ? '-' : `${Math.round(value)} ms`);
const rows = [];
for (const vus of steps) {
  const base = join(results, `step-${topology}-${engine}-${vus}`);
  if (!existsSync(`${base}.json`)) {
    rows.push([vus, 'no result', '', '', '', '', '', '', '']);
    continue;
  }
  const { metrics } = JSON.parse(readFileSync(`${base}.json`, 'utf8'));
  const status = (code) => metrics[`status_${code}`]?.count ?? 0;
  const requests = metrics.http_reqs.count;
  const failed = metrics.http_req_failed.passes;
  const duration = metrics.http_req_duration;
  const node = usage(`${base}.stats.log`);
  const share = (cpu) =>
    `${(cpu / 100).toFixed(2)} cores (${((cpu / cpuLimit) * 100).toFixed(0)}%)`;
  rows.push([
    vus,
    requests,
    `${metrics.http_reqs.rate.toFixed(0)}/s`,
    `${failed} (${((failed / requests) * 100).toFixed(2)}%)`,
    `200:${status(200)} 502:${status(502)} 504:${status(504)} none:${status(0)}`,
    ms(duration['p(95)']),
    share(node.averageCpu),
    share(node.peakCpu),
    `${node.peakMem.toFixed(0)} MiB`,
  ]);
}
const header = [
  'VUs',
  'Requests',
  'Rate',
  'Failed',
  'Statuses',
  'p95',
  'Chat node CPU average',
  'Chat node CPU peak',
  'Chat node memory peak',
];
const table = [header, header.map(() => '---'), ...rows]
  .map((row) => `| ${row.join(' | ')} |`)
  .join('\n');
console.log(`\nTopology: ${topology}, chat node: ${chatNode} (${chatNodeCpus} CPUs)\n\n${table}`);
