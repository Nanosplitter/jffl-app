import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { onRequest, type Request } from 'firebase-functions/v2/https';
import { answerExcerpt } from '../../src/socialPreview.ts';
import { joinRosterWeeks, rosterWeekId, rosterWeeks, ROSTER_WEEKS, type StoredRoster } from '../../src/rosterWeeks.ts';
import { handleFeedback, visitorCode } from './feedback.ts';
import { firestoreDeps } from './feedbackStore.ts';
import { handleGallery, handleImage, handlePage, type SocialStore } from './http.ts';

if (!getApps().length) initializeApp();

const leagues = new Set(['premier', 'championship', 'league-one']);

function store(): SocialStore {
  const db = getFirestore();
  return {
    async league(slug) {
      if (!leagues.has(slug)) return null;
      const snapshot = await db.collection('publicLeagues').doc(slug).get();
      return snapshot.exists ? snapshot.data() ?? null : null;
    },
    async roster(slug) {
      if (!leagues.has(slug)) return null;
      const snapshot = await db.collection('publicRosters').doc(slug).get();
      if (!snapshot.exists) return null;
      const main = snapshot.data() as StoredRoster;
      const weeks = rosterWeeks(main);
      const docs = weeks.length ? await db.getAll(...weeks.map(week => db.collection(ROSTER_WEEKS).doc(rosterWeekId(main.season!, slug, week)))) : [];
      return joinRosterWeeks(main, docs.map(item => item.exists ? item.data() : null));
    },
    async share(id) {
      if (!/^[A-Za-z0-9]{10,128}$/.test(id)) return null;
      const snapshot = await db.collection('shares').doc(id).get();
      if (!snapshot.exists) return null;
      const data = snapshot.data() ?? {};
      const messages = await snapshot.ref.collection('messages').limit(12).get().catch(() => null);
      const answer = messages?.docs.map(item => item.data()).filter(item => item.role === 'assistant' && typeof item.text === 'string').sort((a, b) => Number(a.order) - Number(b.order))[0];
      return { title: data.title, createdAt: data.createdAt, excerpt: answer ? answerExcerpt(String(answer.text)) : '' };
    },
    async liveWeek(season, week) {
      if (!Number.isInteger(season) || !Number.isInteger(week) || week < 1 || week > 18) return null;
      const snapshot = await db.collection('publicLiveWeeks').doc(`${season}-premier-${week}`).get();
      return snapshot.exists ? snapshot.data() ?? null : null;
    },
    async timeline(season, slug, week, past) {
      if (!leagues.has(slug) || !Number.isInteger(season) || !Number.isInteger(week) || week < 1 || week > 18) return null;
      const ref = past
        ? db.collection('publicLiveWeeks').doc(`${season}-${slug}-${week}`)
        : db.collection('publicLive').doc(slug);
      const snapshot = await ref.get();
      if (!snapshot.exists) return null;
      const data = snapshot.data() ?? {};
      if (data.week !== week || data.season !== season) return null;
      return { series: data.series ?? {}, games: data.games ?? {} };
    },
  };
}

function header(req: Request, name: string) {
  const value = req.header(name);
  return value?.split(',')[0]?.trim();
}

function searchOf(req: Request) {
  const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  return query;
}

const region = 'us-east1' as const;

export const socialPage = onRequest({ region, memory: '256MiB', timeoutSeconds: 20, maxInstances: 5, concurrency: 20 }, async (req, res) => {
  const result = await handlePage(req.path, searchOf(req), header(req, 'x-forwarded-host') || header(req, 'host'), header(req, 'x-forwarded-proto'), store());
  res.set(result.headers).status(result.status).send(result.body);
});

export const socialImage = onRequest({ region, memory: '512MiB', timeoutSeconds: 20, maxInstances: 5, concurrency: 4 }, async (req, res) => {
  const target = typeof req.query.path === 'string' ? req.query.path : '/';
  const result = await handleImage(target, store());
  res.set(result.headers).status(result.status).send(result.body);
});

export const socialGallery = onRequest({ region, memory: '1GiB', timeoutSeconds: 60, maxInstances: 2, concurrency: 1 }, async (req, res) => {
  const result = await handleGallery(store(), 'Examples use the current public league snapshots.');
  res.set(result.headers).status(result.status).send(result.body);
});

const githubAppId = defineSecret('GITHUB_APP_ID');
const githubAppPrivateKey = defineSecret('GITHUB_APP_PRIVATE_KEY');
const githubAppInstallationId = defineSecret('GITHUB_APP_INSTALLATION_ID');

export const siteFeedback = onRequest({ region, memory: '256MiB', timeoutSeconds: 30, maxInstances: 2, concurrency: 10, secrets: [githubAppId, githubAppPrivateKey, githubAppInstallationId] }, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  // A JSON body makes a browser ask permission before another site can post here, and none is given.
  if (req.method === 'POST' && !req.is('application/json')) { res.status(415).send({ error: 'type' }); return; }
  try {
    const app = { id: githubAppId.value().trim(), privateKey: githubAppPrivateKey.value(), installationId: githubAppInstallationId.value().trim() };
    const day = new Date().toISOString().slice(0, 10);
    const address = header(req, 'fastly-client-ip') || header(req, 'x-forwarded-for') || req.ip || 'unknown';
    const result = await handleFeedback(req.method, req.body, visitorCode(address, app.privateKey, day), firestoreDeps(getFirestore(), app, day));
    res.status(result.status).send(result.body);
  } catch (error) {
    console.error(`JFFL feedback could not be saved: ${error instanceof Error ? error.message : String(error)}`);
    res.status(500).send({ error: 'failed' });
  }
});
