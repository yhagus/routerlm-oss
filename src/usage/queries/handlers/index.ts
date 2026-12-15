import { ListFilterChoicesHandler } from './list-filter-choices.handler';
import { ListUsageLogsHandler } from './list-usage-logs.handler';
import { ShowUsageLogHandler } from './show-usage-log.handler';
import { SummarizeUsageHandler } from './summarize-usage.handler';

export const QueryHandlers = [
  ListFilterChoicesHandler,
  ListUsageLogsHandler,
  SummarizeUsageHandler,
  ShowUsageLogHandler,
];
