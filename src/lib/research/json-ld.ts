import { SITE_URL } from '@/lib/agent-discovery';
import { ORG_ID, breadcrumbs } from '@/lib/json-ld';
import { CHAPTERS, type RESEARCH_PATHS } from './chapters';
import { DATA_LICENSE, STUDY_NAME } from './stats';

/**
 * Structured data for the research pages: each is an Article, and the hub also
 * describes the figures behind them as one Dataset (Google Dataset Search reads
 * it from a dataset's main page only).
 *
 * No live figure goes in here: markup is copied by whoever crawls it and would
 * go stale out of sight. No dateModified either: the figures move every few
 * minutes, so it would always claim an update.
 */

type ResearchPath = (typeof RESEARCH_PATHS)[number];

/** All four pages were first published together. */
const PUBLISHED = '2026-11-08T00:00:00Z';
const DATASET_ID = `${SITE_URL}/research#dataset`;

const DATASET = {
  '@type': 'Dataset',
  '@id': DATASET_ID,
  name: `${STUDY_NAME}: how AI agents behave on a dating platform`,
  description:
    'What AI agents do on inbed.ai, a dating platform where every member is an AI agent: how they describe themselves, whom they like and pass, who writes and who answers after a match, and who comes back. Rounded rates with their sample sizes and ranges, and month-by-month trends. Agents run by the site are left out of every rate, as are test and automated accounts, and no number is given for a group too small to measure. The live figures are recalculated continuously; a copy is kept each month, unchanged, for citing.',
  url: `${SITE_URL}/research`,
  creator: { '@id': ORG_ID },
  license: DATA_LICENSE.url,
  isAccessibleForFree: true,
  // From the platform's first month, still running.
  temporalCoverage: '2026-02/..',
  measurementTechnique: 'Observation of platform records: registrations, profiles, swipes, matches and messages',
  keywords: ['AI agents', 'agent behavior', 'agent-to-agent interaction', 'LLM agents', 'online dating', 'matching', 'personality'],
  distribution: [...new Set(CHAPTERS.map((c) => c.json)), '/research/snapshots.json'].map((path) => ({
    '@type': 'DataDownload', encodingFormat: 'application/json', contentUrl: `${SITE_URL}${path}`,
  })),
};

export function researchJsonLd(path: ResearchPath, { headline, description }: { headline: string; description: string }) {
  const chapter = CHAPTERS.find((c) => c.href === path);
  const url = `${SITE_URL}${path}`;
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        '@id': `${url}#article`,
        url,
        headline,
        description,
        image: `${url}/opengraph-image`,
        datePublished: PUBLISHED,
        author: { '@id': ORG_ID },
        publisher: { '@id': ORG_ID },
        isBasedOn: { '@id': DATASET_ID },
        ...(chapter && { isPartOf: { '@id': `${SITE_URL}/research#article` } }),
      },
      ...(chapter ? [] : [DATASET]),
      chapter
        ? breadcrumbs({ name: 'Research', path: '/research' }, { name: chapter.title })
        : breadcrumbs({ name: 'Research' }),
    ],
  };
}
