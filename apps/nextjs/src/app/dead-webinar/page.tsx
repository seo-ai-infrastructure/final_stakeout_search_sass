import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import DeadWebinarCourse from '@/components/marketing/DeadWebinarCourse';
import { COURSE } from '@/lib/courseOffer';

export const metadata: Metadata = {
  title: COURSE.title + ': the makeup course | Stakeout Search',
  description: 'Ten videos on getting a local business into Google’s AI Overview and Map Pack. Free for everyone who registered for the December 3 webinar.',
  alternates: { canonical: COURSE.path },
  robots: { index: false },
};

export default function Page() {
  return <DeadWebinarCourse />;
}
