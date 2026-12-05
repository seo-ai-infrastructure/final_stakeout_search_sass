import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import DeadWebinarCourse from '@/components/marketing/DeadWebinarCourse';
import { COURSE } from '@/lib/courseOffer';

/** The December 3 webinar's own page: the session is over, so it holds the makeup course, the downloads and the research list. */
export const metadata: Metadata = {
  title: COURSE.title + ': the makeup course for Green Grids, Dead Phones | Stakeout Search',
  description: 'The December 3 webinar, recorded properly: nine videos on getting a local business named in Google’s AI Overview and other AI answers, with the slides and the free Chrome extension.',
  alternates: { canonical: COURSE.path },
};

export default function Page() {
  return <DeadWebinarCourse />;
}
