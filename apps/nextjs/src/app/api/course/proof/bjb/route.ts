import { InputError } from '@stakeout/core/grid';
import { errorResponse } from '@/lib/api';
import { requireCourseAccess } from '@/lib/course';
import { getBjbProofCaseStudy, getBjbProofOriginal } from '@/lib/courseProof';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const privateHeaders = {
  'Cache-Control': 'private, no-store',
  Vary: 'Cookie',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

/** The replay's case study and its original file share the existing course gate. */
export async function GET(req: Request) {
  try {
    await requireCourseAccess();
    const download = new URL(req.url).searchParams.get('download');
    if (download !== null && download !== 'original') throw new InputError('Unknown case-study download.', 400);

    if (download === 'original') {
      const source = getBjbProofOriginal();
      return new Response(source.html, {
        headers: {
          ...privateHeaders,
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="BJB_Proof_Screenshot_Studio.html"',
          'Content-Security-Policy': "sandbox; default-src 'none'; base-uri 'none'; form-action 'none'",
        },
      });
    }

    return Response.json(getBjbProofCaseStudy(), { headers: privateHeaders });
  } catch (error) {
    const response = errorResponse(error);
    for (const [key, value] of Object.entries(privateHeaders)) response.headers.set(key, value);
    return response;
  }
}
