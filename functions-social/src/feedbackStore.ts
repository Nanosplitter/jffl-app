import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { createIssue, withinLimits, type FeedbackDeps, type GitHubApp } from './feedback.ts';

export function firestoreDeps(db: Firestore, app: GitHubApp, day: string): FeedbackDeps {
  return {
    allow(visitor) {
      const ref = db.collection('_feedbackLimits').doc(day);
      return db.runTransaction(async transaction => {
        const counts = ((await transaction.get(ref)).data()?.counts ?? {}) as Record<string, number>;
        if (!withinLimits(counts, visitor)) return false;
        transaction.set(ref, { counts: { ...counts, [visitor]: (counts[visitor] ?? 0) + 1 } });
        return true;
      });
    },
    async save(feedback) {
      return db.collection('feedback').add({ ...feedback, createdAt: FieldValue.serverTimestamp(), issueStatus: 'pending' });
    },
    file: feedback => createIssue(feedback, app),
  };
}
