import { useState } from 'react';
import useSWR from 'swr';
import { Cpu, ChevronDown, ChevronRight } from 'lucide-react';
import { fetcher } from '../../lib/fetch';
import { useEndpoints, type EndpointConfig } from '../../hooks/useEndpoints';

interface ModelStats {
  model: string;
  endpoint_id: string | null;
  endpoint_name: string | null;
  replies: number;
  prompt_tokens: number;
  completion_tokens: number;
  tokens_per_second: number | null;
  first_token_ms: number | null;
  estimated: boolean;
  last_used: string;
}

interface Stats {
  totals: {
    projects: number;
    chats: number;
    messages: { user: number; assistant: number; total: number };
    timed_replies: number;
    prompt_tokens: number;
    completion_tokens: number;
  };
  speed: { tokens_per_second: number | null; first_token_ms: number | null; estimated: boolean };
  models: ModelStats[];
  activity: { day: string; messages: number }[];
}

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const num = (n: number) => (n >= 10_000 ? compact.format(n) : n.toLocaleString());
const secs = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
const dayLabel = (day: string) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });

const heading = 'text-xs font-medium text-monastery-text-secondary uppercase tracking-wider';

function StatTile({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl bg-monastery-dark-bg px-4 py-3">
      <div className="text-xs text-monastery-text-muted">{label}</div>
      <div className="text-2xl font-semibold text-monastery-text-primary mt-0.5">{value}</div>
      {note && <div className="text-[11px] text-monastery-text-muted mt-0.5">{note}</div>}
    </div>
  );
}

/** Messages you sent per day: one series, so no legend — the heading names it. */
function ActivityStrip({ days }: { days: Stats['activity'] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map(d => d.messages));
  const total = days.reduce((n, d) => n + d.messages, 0);
  const readout = hover === null
    ? `${num(total)} message${total === 1 ? '' : 's'} in the last ${days.length} days`
    : `${dayLabel(days[hover].day)}: ${days[hover].messages} message${days[hover].messages === 1 ? '' : 's'}`;

  return (
    <div>
      <div className="text-xs text-monastery-text-secondary h-4 mb-2" aria-live="polite">{readout}</div>
      <div className="flex items-end h-20 border-b border-monastery-dark-border" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (
          // The whole column is the hit target, bigger than the bar itself.
          <div
            key={d.day}
            tabIndex={0}
            aria-label={`${dayLabel(d.day)}: ${d.messages} messages`}
            onMouseEnter={() => setHover(i)}
            onFocus={() => setHover(i)}
            onBlur={() => setHover(null)}
            className="flex-1 h-full flex items-end justify-center outline-none focus-visible:bg-monastery-dark-tertiary rounded-t"
          >
            {d.messages > 0 && (
              <div
                className={`w-full max-w-[24px] mx-[2px] rounded-t transition-colors ${hover === i ? 'bg-monastery-lantern' : 'bg-monastery-pine'}`}
                style={{ height: `${Math.max(4, (d.messages / max) * 100)}%` }}
              />
            )}
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-monastery-text-muted mt-1">
        <span>{dayLabel(days[0].day)}</span>
        <span>Today</span>
      </div>
    </div>
  );
}

function ModelTable({ models }: { models: ModelStats[] }) {
  const th = 'px-3 py-2 font-medium text-left';
  const td = 'px-3 py-2';
  const right = 'text-right tabular-nums';
  return (
    <div className="rounded-xl border border-monastery-dark-border overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="text-monastery-text-muted bg-monastery-dark-bg">
          <tr>
            <th className={th}>Model</th>
            <th className={th}>Connection</th>
            <th className={`${th} ${right}`}>Replies</th>
            <th className={`${th} ${right}`}>Speed</th>
            <th className={`${th} ${right}`}>First token</th>
            <th className={`${th} ${right}`}>Tokens out</th>
            <th className={`${th} ${right}`}>Last used</th>
          </tr>
        </thead>
        <tbody className="text-monastery-text-secondary">
          {models.map(m => (
            <tr key={`${m.model}-${m.endpoint_id}`} className="border-t border-monastery-dark-border">
              <td className={`${td} text-monastery-text-primary font-medium max-w-[14rem] truncate`} title={m.model}>{m.model}</td>
              <td className={`${td} max-w-[10rem] truncate`}>{m.endpoint_name ?? <span className="italic text-monastery-text-muted">removed</span>}</td>
              <td className={`${td} ${right}`}>{num(m.replies)}</td>
              <td className={`${td} ${right}`} title={m.estimated ? 'Some replies were estimated from streamed chunks' : undefined}>
                {m.tokens_per_second != null ? `${m.estimated ? '≈' : ''}${m.tokens_per_second} tok/s` : '—'}
              </td>
              <td className={`${td} ${right}`}>{m.first_token_ms != null ? secs(m.first_token_ms) : '—'}</td>
              <td className={`${td} ${right}`}>{num(m.completion_tokens)}</td>
              <td className={`${td} ${right}`}>{new Date(m.last_used).toLocaleDateString()}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One connection with the models it serves right now (a live /v1/models call). */
function ConnectionModels({ endpoint }: { endpoint: EndpointConfig }) {
  const { data, error, isLoading } = useSWR<{ id: string }[]>(
    `/api/models?endpoint_id=${encodeURIComponent(endpoint.id)}`, fetcher, { revalidateOnFocus: false },
  );
  const [open, setOpen] = useState(false);
  const models = data ?? [];
  const status = isLoading ? 'checking…'
    : error ? 'unreachable'
    : `${models.length} model${models.length === 1 ? '' : 's'}`;
  const shown = open ? models : models.slice(0, 8);

  return (
    <div className="rounded-xl bg-monastery-dark-bg px-4 py-3">
      <div className="flex items-center gap-2">
        <Cpu size={14} className="text-monastery-lantern shrink-0" />
        <span className="text-sm text-monastery-text-primary font-medium truncate">{endpoint.name}</span>
        <span className="text-[11px] text-monastery-text-muted truncate">{endpoint.base_url}</span>
        <span className={`ml-auto text-xs shrink-0 ${error ? 'text-status-error' : 'text-monastery-text-secondary'}`}>{status}</span>
      </div>
      {models.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {shown.map(m => (
            <span key={m.id} className="px-2 py-0.5 rounded-md bg-monastery-dark-tertiary text-[11px] text-monastery-text-secondary max-w-full truncate" title={m.id}>
              {m.id}
            </span>
          ))}
          {models.length > 8 && (
            <button onClick={() => setOpen(o => !o)} className="flex items-center gap-0.5 px-2 py-0.5 text-[11px] text-monastery-lantern hover:underline">
              {open ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
              {open ? 'Show fewer' : `${models.length - 8} more`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function StatsSection() {
  const { data: s, error } = useSWR<Stats>('/api/stats', fetcher, { revalidateOnFocus: false });
  const { endpoints } = useEndpoints();

  if (error) return <p className="text-sm text-status-error">Couldn't load stats: {String(error.message || error)}</p>;
  if (!s) return <p className="text-sm text-monastery-text-muted">Loading…</p>;

  const { totals, speed } = s;
  return (
    <div className="space-y-7">
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatTile label="Projects" value={num(totals.projects)} />
        <StatTile label="Chats" value={num(totals.chats)} />
        <StatTile label="Messages" value={num(totals.messages.total)}
          note={`${num(totals.messages.user)} sent · ${num(totals.messages.assistant)} replies`} />
        <StatTile label="Avg speed"
          value={speed.tokens_per_second != null ? `${speed.estimated ? '≈' : ''}${speed.tokens_per_second}` : '—'}
          note={speed.tokens_per_second != null ? 'tokens per second' : 'after your next chat'} />
        <StatTile label="Avg first token"
          value={speed.first_token_ms != null ? secs(speed.first_token_ms) : '—'}
          note={speed.first_token_ms != null ? `over ${num(totals.timed_replies)} timed replies` : 'after your next chat'} />
      </section>

      <section>
        <h3 className={`${heading} mb-3`}>Messages sent per day</h3>
        <ActivityStrip days={s.activity} />
      </section>

      <section>
        <h3 className={`${heading} mb-1`}>Models you've used</h3>
        <p className="text-xs text-monastery-text-muted mb-3">
          Speed is weighted by tokens and timed from first token to last; replies before this was added weren't timed.
        </p>
        {s.models.length > 0
          ? <ModelTable models={s.models} />
          : <p className="text-sm text-monastery-text-muted italic">No timed replies yet — send a message and come back.</p>}
      </section>

      <section>
        <h3 className={`${heading} mb-3`}>Models available per connection</h3>
        {endpoints.length > 0
          ? <div className="space-y-2">{endpoints.map(ep => <ConnectionModels key={ep.id} endpoint={ep} />)}</div>
          : <p className="text-sm text-monastery-text-muted italic">No connections yet — add one under Models.</p>}
      </section>
    </div>
  );
}
