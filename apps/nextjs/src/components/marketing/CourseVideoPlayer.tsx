/** Shared by the existing webinar course and private Lab lessons. The caller must
 * authorize the video ID before rendering. YouTube itself controls video access. */
export default function CourseVideoPlayer({youtubeId,title,emptyText='This video appears here as soon as it is ready.'}:{youtubeId:string|null;title:string;emptyText?:string}){
 return <div className="relative aspect-video overflow-hidden rounded-[14px] border border-white/[0.12] bg-[#05070b]">
  {youtubeId&&/^[\w-]{11}$/.test(youtubeId)?<iframe key={youtubeId} src={'https://www.youtube-nocookie.com/embed/'+youtubeId+'?rel=0'} title={title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen className="absolute inset-0 h-full w-full border-0"/>:<div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center"><p className="text-xl font-bold">Coming soon</p><p className="max-w-sm text-[15px] text-[#B6BEC9]">{emptyText}</p></div>}
 </div>;
}
