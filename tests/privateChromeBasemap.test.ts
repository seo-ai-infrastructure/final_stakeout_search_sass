import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { buildChromeBasemap, chromeMapTileUrl } from '../apps/nextjs/src/lib/private-reports/chromeBasemap';
import { chromeMapViewportTiles, fitChromeMapProjection, projectChromeCoordinate, fitsSavedChromeBasemap } from '../apps/nextjs/src/lib/private-reports/mapProjection';

function crc32(bytes: Buffer) {
  let value = 0xffffffff;
  for (const byte of bytes) {
    value ^= byte;
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  }
  return (value ^ 0xffffffff) >>> 0;
}
function pngChunk(type: string, data: Buffer) {
  const name = Buffer.from(type), size = Buffer.alloc(4), crc = Buffer.alloc(4);
  size.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([size, name, data, crc]);
}
// A deliberately uniform test tile, not a geographic asset or a production fallback.
const header = Buffer.alloc(13); header.writeUInt32BE(256, 0); header.writeUInt32BE(256, 4); header[8] = 8; header[9] = 2;
const rows = Buffer.alloc((256 * 3 + 1) * 256, 235);
for (let row = 0; row < 256; row++) rows[row * (256 * 3 + 1)] = 0;
const png = Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), pngChunk('IHDR', header), pngChunk('IDAT', deflateSync(rows)), pngChunk('IEND', Buffer.alloc(0))]);

function checkInside(points: {lat:number;lng:number}[]) {
  const projection = fitChromeMapProjection(points);
  for (const point of points) {
    const pixel = projectChromeCoordinate(point.lat, point.lng, projection);
    const x = (pixel.x - projection.worldPixelOrigin.x) / projection.pixelWidth;
    const y = (pixel.y - projection.worldPixelOrigin.y) / projection.pixelHeight;
    assert.ok(x >= 0.139 && x <= 0.861 && y >= 0.139 && y <= 0.861);
  }
  assert.ok(chromeMapViewportTiles(projection).length <= 42);
  assert.ok(Math.abs(projection.pixelWidth / projection.pixelHeight - 1.44) < 1e-9);
  return projection;
}

test('private map fits each market and a one-point scan against its own geographic extent', () => {
  const florida = checkInside([{lat:28.10,lng:-82.02},{lat:27.98,lng:-81.88}]);
  const newYork = checkInside([{lat:40.96,lng:-73.47},{lat:40.82,lng:-73.30}]);
  assert.notDeepEqual(florida.worldPixelOrigin, newYork.worldPixelOrigin);
  const single = checkInside([{lat:47.6062,lng:-122.3321}]);
  assert.ok(single.pixelWidth > 700);
  const center = projectChromeCoordinate(47.6062,-122.3321,single);
  assert.ok(Math.abs((center.x-single.worldPixelOrigin.x)/single.pixelWidth-0.5) < 1e-9);
});

test('private map preserves local antimeridian alignment and safe polar coordinates', () => {
  const crossing = checkInside([{lat:10.1,lng:179.95},{lat:10.0,lng:-179.95}]);
  assert.ok(crossing.zoom > 8, 'A local dateline scan must not become a whole-world map');
  for (const tile of chromeMapViewportTiles(crossing)) assert.ok(tile.x>=0 && tile.x<2**tile.zoom);
  const polar = fitChromeMapProjection([{lat:90,lng:12}]);
  const point = projectChromeCoordinate(90,12,polar);
  assert.ok(Number.isFinite(point.y));
});

test('the saved map is eligible only when every requested coordinate lies inside its actual extent',()=>{
  assert.equal(fitsSavedChromeBasemap([{lat:28.04,lng:-81.95}]),true);
  assert.equal(fitsSavedChromeBasemap([{lat:28.04,lng:-81.95},{lat:40.90,lng:-73.40}]),false);
  assert.equal(fitsSavedChromeBasemap([{lat:40.90,lng:-73.40}]),false);
  assert.equal(fitsSavedChromeBasemap([{lat:NaN,lng:-81.95}]),false);
  assert.equal(fitsSavedChromeBasemap([]),false);
});

test('private basemap embeds only bounded current-view provider tiles and identifies/cache requests', async () => {
  const requested: {url:string;options:RequestInit & {next?:{revalidate:number}}}[] = [];
  const map = await buildChromeBasemap([{lat:40.96,lng:-73.47},{lat:40.82,lng:-73.30}], {
    allowExternalRequests: true,
    fetcher: (async (url,options) => {
      requested.push({url:String(url),options:options!});
      return new Response(new Uint8Array(png),{headers:{'content-type':'image/png','content-length':String(png.length)}});
    }) as typeof fetch,
  });
  assert.equal(map.status,'available');
  assert.ok(requested.length>0 && requested.length<=42);
  for (const request of requested) {
    assert.match(request.url,/^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/);
    assert.equal(request.options.redirect,'error');
    assert.equal(request.options.cache,'force-cache');
    assert.equal(request.options.next?.revalidate,604800);
    assert.match(new Headers(request.options.headers).get('user-agent')!,/^StakeoutSearchPrivateReports\//);
    assert.equal(new Headers(request.options.headers).get('referer'),'https://www.stakeoutsearch.com/');
  }
  assert.match(map.dataUrl,/^data:image\/webp;base64,/);
  const bytes=Buffer.from(map.dataUrl.split(',')[1],'base64');
  const metadata=await sharp(bytes).metadata();
  assert.equal(metadata.width,1440); assert.equal(metadata.height,1000);
  assert.ok(bytes.length<700*1024);
  const {data:pixel}=await sharp(bytes).extract({left:720,top:500,width:1,height:1}).raw().toBuffer({resolveWithObject:true});
  assert.ok(pixel[0]>=230 && pixel[0]<=240,'The composed tile pixels must survive rasterization');
  assert.match(map.attribution,/OpenStreetMap/);
});

test('tile rejection produces an explicitly unavailable neutral map with the same coordinate frame', async () => {
  const points=[{lat:34.06,lng:-118.29},{lat:34.01,lng:-118.20}];
  const projection=fitChromeMapProjection(points);
  const unavailable = await buildChromeBasemap(points,{allowExternalRequests:true,fetcher:(async()=>new Response('<html>Unavailable</html>',{status:503})) as typeof fetch});
  assert.equal(unavailable.status,'unavailable');
  assert.deepEqual(unavailable.projection,projection);
  assert.equal(unavailable.attributionUrl,null);
  const svg=Buffer.from(unavailable.dataUrl.split(',')[1],'base64').toString();
  assert.match(svg,/Basemap unavailable/);
  assert.doesNotMatch(svg,/<image|Lakeland|Stuart/);
  const oversized=await buildChromeBasemap(points,{allowExternalRequests:true,fetcher:(async()=>new Response('x',{headers:{'content-type':'image/png','content-length':'999999'}})) as typeof fetch});
  assert.equal(oversized.status,'unavailable');
});

test('private map timeout and invalid coordinates do not cause unbounded tile work',async()=>{
  let calls=0;
  const start=Date.now();
  const result=await buildChromeBasemap([{lat:51.5,lng:-0.1}],{allowExternalRequests:true,timeoutMs:30,fetcher:((_url,options)=>new Promise((_resolve,reject)=>{
    calls++; options!.signal!.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
  })) as typeof fetch});
  assert.equal(result.status,'unavailable');
  assert.ok(Date.now()-start<1000);
  assert.ok(calls<=6);
  const empty=await buildChromeBasemap([{lat:NaN,lng:Infinity}],{fetcher:(async()=>{throw new Error('Must not fetch');}) as typeof fetch});
  assert.equal(empty.status,'unavailable');
  assert.match(empty.message,/No valid location/);
});

test('external street maps require an explicit server-side opt-in',async()=>{
  let calls=0;
  const result=await buildChromeBasemap([{lat:51.5,lng:-0.1}],{fetcher:(async()=>{calls++;throw new Error('Must not fetch');}) as typeof fetch});
  assert.equal(calls,0); assert.equal(result.status,'unavailable');
  assert.match(result.message,/not enabled/);
});

test('tile URLs cannot select arbitrary hosts, redirect paths or out-of-range addresses',()=>{
  assert.equal(chromeMapTileUrl({zoom:2,x:1,y:2}),'https://tile.openstreetmap.org/2/1/2.png');
  for(const tile of [{zoom:2,x:-1,y:2},{zoom:2,x:4,y:2},{zoom:2,x:1,y:NaN},{zoom:24,x:1,y:2}]) assert.throws(()=>chromeMapTileUrl(tile));
});
