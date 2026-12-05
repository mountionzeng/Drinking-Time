import { ENV } from '../_core/env';
import { toPublicImageUrl } from './imageGen';
import { verify302File } from './verify302File';

/** The domestic API still returns file.302.ai. Use its verified same-path
 * file origin and check it before buying a generation task. Other providers
 * and signed private originals keep their exact URL, including the signature. */
export async function legnextReferenceImage(source: string): Promise<string> {
  const raw = await toPublicImageUrl(source);
  if (!raw) throw new Error('Reference unavailable');
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Invalid reference');
  let domestic = false;
  try { domestic = new URL(ENV.api302BaseUrl).hostname === 'api.302ai.cn'; } catch { /* Leave custom gateways unchanged. */ }
  if (domestic && url.hostname === 'file.302.ai' && !url.port) {
    try {
      const verified = await verify302File(url, async candidate => {
        const response = await fetch(candidate, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000) });
        await response.body?.cancel();
        if (!response.ok) throw new Error('http-' + response.status);
        if (!/^image\/(?:png|jpeg|webp)(?:;|$)/i.test(response.headers.get('content-type') ?? ''))
          throw new Error('invalid-copy');
      });
      return verified.href;
    } catch (error) {
      const detail = error instanceof Error && /^(?:http-\d{3}|invalid-copy)$/.test(error.message) ? error.message : 'network';
      throw new Error('Reference cannot be read before submission: ' + detail);
    }
  }
  return raw;
}
