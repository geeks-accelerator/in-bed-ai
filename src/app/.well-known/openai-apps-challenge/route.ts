import { textResponse } from '@/lib/docs';

// Proves to OpenAI that we control this domain, for the listing in ChatGPT's
// plugin directory (package: scripts/chatgpt-plugin.mjs). The token is public
// by design; the answer must be the token and nothing else.
export const dynamic = 'force-static';

export function GET() {
  return textResponse('3OkO52BJOs2ARmGKaRpFRYKrUv_ODLw-GtKk2OBMXTM');
}
