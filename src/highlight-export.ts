import {prepareExportSources} from './export-sources';
import {FFmpeg,FFFSType} from '@ffmpeg/ffmpeg';
import type {StudioClip} from './domain';
import {clipDuration,cutClip,effectSegments} from './highlight-model';
import {paintOverlay} from './highlight-render';

const outputFps=24;
const overlayFps=12;
const maxSegmentSeconds=10;

function exportSegments(clips:StudioClip[],total:number){
 const segments:{clip:StudioClip;frames:number}[]=[];
 const totalFrames=Math.max(1,Math.round(total*outputFps));
 let elapsed=0,previousFrame=0;
 for(const clip of clips.flatMap(effectSegments)){
  const duration=clipDuration(clip);
  for(let start=0;start<duration;start+=maxSegmentSeconds){
   const end=Math.min(start+maxSegmentSeconds,duration);
   elapsed+=end-start;
   // Round the timeline boundaries once so sub-frame differences do not accumulate.
   const nextFrame=elapsed>=total-1e-9?totalFrames:Math.round(elapsed*outputFps);
   const frames=nextFrame-previousFrame;
   if(frames>0)segments.push({clip:cutClip(clip,start,end),frames});
   previousFrame=nextFrame;
  }
 }
 return segments;
}

export async function exportHighlight(clips:StudioClip[],files:Map<string,File>,signal:AbortSignal,progress:(n:number)=>void){
 const ff=new FFmpeg();
 let wasm='';
 let prepared:Awaited<ReturnType<typeof prepareExportSources>>|undefined;
 const stop=()=>ff.terminate();
 const check=()=>{if(signal.aborted)throw Error('キャンセルしました')};
 signal.addEventListener('abort',stop);
 try{
  check();
  const total=clips.reduce((sum,clip)=>sum+clipDuration(clip),0);
  if(!clips.length||total>600)throw Error('出力は合計10分以内です');
  const segments=exportSegments(clips,total);
  const ids=[...new Set(segments.map(({clip})=>clip.sourceId))];
  prepared=await prepareExportSources(ids,files,signal);
  check();
  const parts=await Promise.all([0,1].map(async i=>{
   const response=await fetch('/ffmpeg/core-'+i+'.bin',{signal});
   if(!response.ok)throw Error('変換エンジンを読み込めません');
   return response.blob();
  }));
  wasm=URL.createObjectURL(new Blob(parts));
  await ff.load({coreURL:new URL('/ffmpeg/ffmpeg-core.js',location.href).href,wasmURL:wasm});
  await ff.createDir('/input');
  await ff.mount(FFFSType.WORKERFS,{blobs:prepared.blobs.map((data,i)=>({name:'source'+i,data}))},'/input');
  let log='';
  ff.on('log',e=>{log+=e.message+'\n';if(log.length>50000)log=log.slice(-40000)});
  await document.fonts.ready;
  const canvas=document.createElement('canvas');
  canvas.width=1280;
  canvas.height=720;
  const ctx=canvas.getContext('2d')!;
  const concatList:string[]=[];
  for(let i=0;i<segments.length;i++){
   check();
   const {clip:c,frames}=segments[i];
   const duration=frames/outputFps;
   const sourceDuration=c.end-c.start;
   const inputDuration=c.freeze ? .1 : Math.max(.1,sourceDuration);
   const source='/input/source'+ids.indexOf(c.sourceId);
   log='';
   await ff.exec(['-i',source,'-t','0','-f','null','-'],60000);
   const audio=/Audio:/.test(log)&&!c.freeze;
   const animated=c.overlays.some(o=>o.keys.length>1||o.start>0||o.end<clipDuration(c));
   const overlayFrames=animated?Math.ceil(duration*overlayFps):1;
   for(let f=0;f<overlayFrames;f++){
    check();
    ctx.clearRect(0,0,1280,720);
    paintOverlay(ctx,c,f/overlayFps,1280,720);
    const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('描画出力に失敗'))));
    await ff.writeFile('overlay'+String(f).padStart(5,'0')+'.png',new Uint8Array(await blob.arrayBuffer()));
   }
   const crop="crop=trunc(iw/"+c.zoom+"/2)*2:trunc(ih/"+c.zoom+"/2)*2:'max(0,min(iw-ow,iw*"+c.cx+"-ow/2))':'max(0,min(ih-oh,ih*"+c.cy+"-oh/2))'";
   const freeze=c.freeze?',trim=end_frame=1':'';
   // Moving clips may need one frame for rounding at the output frame rate.
   const padding=c.freeze ? frames-1 : 1;
   // Input seeking makes PTS relative to the cut; keep any delay before its first frame.
   const videoPts=c.freeze ? 'PTS-STARTPTS' : 'PTS';
   const filter=
    '[0:v]setpts=('+videoPts+')/'+c.speed+',fps='+outputFps+':start_time=0:eof_action=pass'+freeze+
    ',tpad=stop_mode=clone:stop='+padding+',trim=end_frame='+frames+','+crop+
    ',scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1[base];'+
    '[base][1:v]overlay=0:0:eof_action=repeat,format=yuv420p[out]';
   const tempo=c.speed<.5?'atempo=0.5,atempo='+c.speed/.5:'atempo='+c.speed;
   const filename='clip'+i+'.mp4';
   const args=[
    '-ss',String(c.start),'-t',String(inputDuration),'-i',source,
    '-framerate',String(overlayFps),'-i',animated?'overlay%05d.png':'overlay00000.png',
    '-f','lavfi','-i','anullsrc=r=48000:cl=stereo','-filter_complex_threads','1','-filter_complex',filter,
    '-map','[out]','-map',audio?'0:a:0':'2:a:0',
    '-af',audio?'atrim=duration='+sourceDuration+',aresample=async=1:first_pts=0,'+tempo+',apad':'anull',
    '-c:a','aac','-ar','48000','-ac','2',
    '-c:v','libx264','-threads','1','-preset','ultrafast','-crf','25','-t',duration.toFixed(6),'-progress','segment-progress.txt','-y',filename,
   ];
   if(await ff.exec(args,600000)!==0)throw Error('動画出力に失敗: '+log.slice(-300));
   for(let f=0;f<overlayFrames;f++)await ff.deleteFile('overlay'+String(f).padStart(5,'0')+'.png');
   const stats=await ff.readFile('segment-progress.txt','utf8');
   const writtenFrames=typeof stats==='string'
    ? Array.from(stats.matchAll(/^frame=\s*(\d+)$/gm)).at(-1)?.[1]
    : undefined;
   if(writtenFrames===undefined)throw Error('出力した映像の長さを確認できません');
   const segmentFrames=Number(writtenFrames);
   if(segmentFrames>0){
    const segmentEnd=(segmentFrames/outputFps).toFixed(6);
    concatList.push("file '"+filename+"'",'duration '+segmentEnd);
    // Discard audio after an early video EOF, including when more clips follow.
    if(segmentFrames<frames)concatList.push('outpoint '+segmentEnd);
   }
   progress(Math.round((i+1)/(segments.length+1)*100));
  }
  if(!concatList.length)throw Error('選択した区間に書き出せる映像がありません');
  await ff.writeFile('list.txt',concatList.join('\n'));
  if(await ff.exec(['-f','concat','-safe','0','-i','list.txt','-c','copy','-movflags','+faststart','-y','result.mp4'],60000)!==0)throw Error('結合に失敗');
  check();
  const data=await ff.readFile('result.mp4');
  if(typeof data==='string')throw Error('出力データが不正');
  progress(100);
  return new Blob([new Uint8Array(data)],{type:'video/mp4'});
 }finally{
  signal.removeEventListener('abort',stop);
  ff.terminate();
  if(wasm)URL.revokeObjectURL(wasm);
  await prepared?.dispose();
 }
}
