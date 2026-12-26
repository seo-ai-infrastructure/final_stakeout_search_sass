/** Whose name the report, its slides, images and reels carry. */
export const stock={name:'Stakeout Search',logo:'',color:'#de2529'};
const usable=b=>b&&typeof b.name==='string'&&b.name.trim()&&(b.name.trim()!==stock.name||b.logo);

/** The account's white label when it has one in force, else ours. */
export function accountBrand(input){
 const b=input.brand;
 return usable(b)?{name:b.name.trim(),logo:b.logo||'',color:b.color||stock.color}:stock;
}
/**
 * What this viewer's report starts with. A client always sees the account's brand. The owner's own
 * exports may use branding saved in this browser, only while the plan includes white label.
 */
export function startingBrand(input,saved){
 return !input.shared&&input.whiteLabel===true&&usable(saved)?saved:accountBrand(input);
}

/** Account logos are made to sit on white, and this report is dark: put one on a white tile. */
export async function logoTile(src){
 const img=new Image();img.src=src;await img.decode();
 const k=Math.min(1,560/img.naturalWidth,220/img.naturalHeight);
 const w=Math.max(1,Math.round(k*img.naturalWidth)),h=Math.max(1,Math.round(k*img.naturalHeight));
 const pad=Math.round(h*.16)+4,cv=document.createElement('canvas');
 cv.width=w+pad*2;cv.height=h+pad*2;
 const c=cv.getContext('2d');
 c.fillStyle='#fff';c.beginPath();c.roundRect(0,0,cv.width,cv.height,Math.round(cv.height*.14));c.fill();
 c.drawImage(img,pad,pad,w,h);
 return cv.toDataURL('image/png');
}
