import 'server-only';

import caseStudy from '@/content/course/bjb-proof-case-study.json';
import original from '@/content/course/bjb-proof-source.json';
import type { CourseProofCaseStudy, CourseProofSource } from '@/lib/courseProofContent';

/** These values must only leave the server after requireCourseAccess succeeds. */
export function getBjbProofCaseStudy(): CourseProofCaseStudy {
  return caseStudy;
}

/** Preserve the supplied studio exactly; never execute it inside the course. */
export function getBjbProofOriginal(): CourseProofSource {
  return original;
}
