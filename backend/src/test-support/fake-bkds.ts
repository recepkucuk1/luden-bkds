/**
 * Sahte BKDS sunucusu — testler ve elle deneme için.
 *
 * Gerçek sunucunun kullandığımız uçlarını aynı şekilde taklit eder (sayfalama
 * dahil). Kişiler uydurmadır. Üretim koduna girmez; yalnız *.test.ts ve
 * scratch denemeleri import eder.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { InnovaActivity, InnovaDailySummary, InnovaIndividual } from '../types/innova.js';

export interface FakeBkdsOptions {
  people: number;
  /** Sunucunun izin verdiği en büyük sayfa — istenen page_size bunu aşamaz. */
  maxPageSize?: number;
  port?: number;
}

export interface FakeBkds {
  url: string;
  /** 'up' normal, 'down' 503 döner, 'hang' hiç cevap vermez. */
  mode: 'up' | 'down' | 'hang';
  /** true ise `page` parametresini yok sayar, hep ilk sayfayı döner. */
  ignorePage: boolean;
  /** Her özet isteğinden sonra çağrılır (sayfalar arası kayma senaryosu için). */
  afterSummaryRequest: (() => void) | null;
  individuals: InnovaIndividual[];
  activities: Map<string, InnovaActivity[]>;
  /** Kişiye şimdiki zamanlı yeni hareket ekler. */
  addActivity(uuid: string, type: 'entry' | 'exit', time?: string): InnovaActivity;
  /** Listede olmayan yeni bir kişi yaratır (hareketi yok). */
  addPerson(): InnovaIndividual;
  close(): Promise<void>;
}

const trToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Istanbul' });

export async function startFakeBkds(opts: FakeBkdsOptions): Promise<FakeBkds> {
  const maxPageSize = opts.maxPageSize ?? 100;
  let seq = 0;

  const makePerson = (): InnovaIndividual => {
    const n = ++seq;
    const id = String(n).padStart(4, '0');
    return {
      uuid: `00000000-0000-4000-8000-00000000${id}`,
      full_name: `ÖRN************${id}`,
      identity_number: `*******${id}`,
      individual_type: n % 10 === 0 ? 2 : 1,
      gender: n % 2 ? 'Kadın' : 'Erkek',
      birth_date: '2015-01-01',
      disability_code: `ENGEL-${id}`,
    };
  };

  const fake: FakeBkds = {
    url: '',
    mode: 'up',
    ignorePage: false,
    afterSummaryRequest: null,
    individuals: [],
    activities: new Map(),
    addActivity(uuid, type, time = new Date().toISOString()) {
      const list = fake.activities.get(uuid) ?? [];
      const act: InnovaActivity = {
        uuid: `${uuid}-a${list.length}`,
        individual_uuid: uuid,
        activity_type: type,
        activity_time: time,
        created_at: time,
        updated_at: time,
        is_matched_manually: false,
        manuel_match_time: null,
        manual_match_similarity_score: null,
        roi_url: '',
      };
      list.push(act);
      fake.activities.set(uuid, list);
      return act;
    },
    addPerson() {
      const p = makePerson();
      fake.individuals.push(p);
      return p;
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };

  // Herkes bugün 00:01'den itibaren birer saniye arayla giriş yapmış olsun.
  const base = new Date(`${trToday()}T00:01:00+03:00`).getTime();
  for (let i = 0; i < opts.people; i++) {
    const p = fake.addPerson();
    fake.addActivity(p.uuid, 'entry', new Date(base + i * 1000).toISOString());
  }

  const paginate = <T>(rows: T[], q: URLSearchParams) => {
    const size = Math.min(Number(q.get('page_size') ?? 20), maxPageSize);
    const page = fake.ignorePage ? 1 : Number(q.get('page') ?? 1);
    const results = rows.slice((page - 1) * size, page * size);
    const hasNext = fake.ignorePage || page * size < rows.length;
    return {
      count: rows.length,
      next: hasNext ? `http://ic-adres/?page=${page + 1}` : null,
      previous: null,
      results,
    };
  };

  const between = (acts: InnovaActivity[], from: number, to: number) =>
    acts
      .filter((a) => Date.parse(a.activity_time) >= from && Date.parse(a.activity_time) <= to)
      .sort((a, b) => Date.parse(a.activity_time) - Date.parse(b.activity_time));

  const summaryRows = (q: URLSearchParams): InnovaDailySummary[] => {
    const from = new Date(q.get('start_time')!).getTime();
    const to = new Date(q.get('end_time')!).getTime();
    const rows: InnovaDailySummary[] = [];
    for (const [uuid, acts] of fake.activities) {
      const inRange = between(acts, from, to);
      if (!inRange.length) continue;
      // Gerçek sunucu yöne bakar: first_entry ilk "giriş", last_exit son "çıkış"
      // okumasıdır. O yönde okuma yoksa ilk/son okumayı koyar.
      const entries = inRange.filter((a) => a.activity_type === 'entry');
      const exits = inRange.filter((a) => a.activity_type === 'exit');
      rows.push({
        individual_uuid: uuid,
        has_manuel_match: false,
        first_entry: (entries[0] ?? inRange[0]).activity_time,
        last_exit: (exits[exits.length - 1] ?? inRange[inRange.length - 1]).activity_time,
      });
    }
    return rows.sort((a, b) => b.first_entry.localeCompare(a.first_entry));
  };

  const handle = (req: IncomingMessage, res: ServerResponse) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (fake.mode === 'hang') return;
    if (fake.mode === 'down') return send(503, { detail: 'bakım' });

    const u = new URL(req.url!, 'http://x');
    const path = u.pathname;
    if (path === '/api/users/login/') return send(200, { access: 'a', refresh: 'r' });
    if (path === '/api/activities/individual-activity/each-individual/') {
      const body = paginate(summaryRows(u.searchParams), u.searchParams);
      send(200, body);
      fake.afterSummaryRequest?.();
      return;
    }
    if (path === '/api/activities/individual-activity/') {
      const acts = between(
        fake.activities.get(u.searchParams.get('individual') ?? '') ?? [],
        Date.parse(u.searchParams.get('start_time')!),
        Date.parse(u.searchParams.get('end_time')!),
      );
      return send(200, paginate(acts, u.searchParams));
    }
    if (path === '/api/activities/bkmsy-individuals/') {
      return send(200, paginate(fake.individuals, u.searchParams));
    }
    const one = path.match(/^\/api\/activities\/bkmsy-individuals\/([^/]+)\/$/);
    const found = one && fake.individuals.find((i) => i.uuid === one[1]);
    return found ? send(200, found) : send(404, { detail: 'yok' });
  };

  const server = createServer(handle);
  await new Promise<void>((r) => server.listen(opts.port ?? 0, '127.0.0.1', r));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return fake;
}
