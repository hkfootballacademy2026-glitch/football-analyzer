import {test,expect} from '@playwright/test';
import {emptyState,standardEvents} from '../src/domain';
import {readFileSync} from 'node:fs';
for(const width of [390,1440])test('multiple videos import, reorder, restore and merge at '+width,async({page})=>{test.setTimeout(180000);await page.setViewportSize({width,height:900});await page.addInitScript(()=>localStorage.setItem('fa-guide','off'));await page.goto('/');await page.locator('main').waitFor();const state=emptyState();state.matches.push({id:'merge',teamId:'',revisionId:'',eventPhases:standardEvents(),opponent:'複数動画',date:'2026-11-15',score:'',format:11,videoName:'',studio:[{id:'p',name:'結合テスト',updatedAt:'2026-11-15',clips:[]}]});await page.evaluate(data=>new Promise<void>(resolve=>{const r=indexedDB.open('football-analyzer-v1');r.onsuccess=()=>{const db=r.result,tx=db.transaction('snapshots','readwrite');tx.objectStore('snapshots').put({id:'main',data});tx.oncomplete=()=>{db.close();resolve();};};}),state);await page.goto('/editor/merge');const input=page.getByLabel('動画を追加',{exact:true});await expect(input).toHaveAttribute('multiple','');const buffer=readFileSync('tests/fixtures/highlight.webm');await input.setInputFiles([{name:'first.webm',mimeType:'video/webm',buffer},{name:'broken.mp4',mimeType:'video/mp4',buffer:Buffer.from('broken')},{name:'second.webm',mimeType:'video/webm',buffer}]);await expect(page.locator('.highlight-timeline>button')).toHaveCount(2);await expect(page.locator('.highlight-video-import [role=alert]')).toContainText('broken.mp4');const order=page.locator('.highlight-merge-order');await expect(order.locator('li').first()).toContainText('first.webm');await order.getByLabel('2番目を前へ',{exact:true}).click();await expect(order.locator('li').first()).toContainText('second.webm');await page.getByLabel('終了（元映像の秒）',{exact:true}).fill('1');await page.getByRole('button',{name:'元に戻す',exact:true}).click();await page.getByRole('button',{name:'元に戻す',exact:true}).click();await expect(order.locator('li').first()).toContainText('first.webm');await page.getByRole('button',{name:'やり直す',exact:true}).click();await expect(order.locator('li').first()).toContainText('second.webm');await page.getByLabel('終了（元映像の秒）',{exact:true}).fill('1');await page.getByRole('button',{name:'保存',exact:true}).click();await expect(page.locator('.save-status')).toContainText('端末に保存済み');await expect(page.locator('.retained-media-status')).not.toContainText('端末に保存中');await expect(page.locator('.retained-media-status')).toContainText('second.webm');await page.reload();await expect(order.locator('li')).toHaveCount(2);await expect(order.locator('li').first()).toContainText('second.webm');await expect(page.getByRole('button',{name:'全クリップを再生',exact:true})).toBeEnabled({timeout:15000});await page.getByRole('button',{name:'全クリップを再生',exact:true}).click();await expect(page.locator('.highlight-timeline>.active')).toContainText('first.webm',{timeout:10000});await expect(page.getByRole('button',{name:'クリップを再生',exact:true})).toBeVisible({timeout:10000});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
 if(width===1440){await page.getByRole('button',{name:'演出付きMP4を書き出す',exact:true}).click();await expect(page.getByRole('link',{name:'MP4を保存',exact:true})).toBeVisible({timeout:120000});const saved=await page.evaluate(()=>new Promise<any>(resolve=>{const r=indexedDB.open('football-analyzer-v1');r.onsuccess=()=>{const db=r.result,q=db.transaction('snapshots').objectStore('snapshots').get('main');q.onsuccess=()=>{resolve(q.result.data.matches[0].studio[0]);db.close();};};}));expect(new Set(saved.clips.map((c:any)=>c.sourceId)).size).toBe(2);const length=saved.clips.reduce((sum:number,c:any)=>sum+(c.end-c.start)/c.speed,0);await expect.poll(()=>page.locator('.highlight-output video').evaluate((v:HTMLVideoElement)=>v.duration)).toBeCloseTo(length,1);}
});

test('timed zoom cuts preserve the selected source duration in the exported MP4',async({page})=>{
 test.setTimeout(180000);
 await page.addInitScript(()=>{
  localStorage.setItem('fa-guide','off');
  localStorage.setItem('fa-team','');
 });
 await page.goto('/');
 await page.locator('main').waitFor();
 const duration=2;
 const state=emptyState();
 state.matches.push({
  id:'zoom-duration',teamId:'',revisionId:'',eventPhases:standardEvents(),
  opponent:'書き出し尺',date:'2026-11-15',score:'',format:11,videoName:'highlight.webm',
  studio:[{id:'project',name:'ズームの尺',updatedAt:'2026-11-15',clips:[{
   id:'clip',tagId:'',sourceId:'zoom-duration',start:0,end:duration,speed:1,freeze:0,
   subtitle:'',zoom:1,cx:.5,cy:.5,overlays:[],
   effects:Array.from({length:6},(_,i)=>({
    id:'zoom-'+i,start:(2*i+1)*.07,end:(2*i+2)*.07,zoom:2,cx:.5,cy:.5,keys:[],
   })),
  }]}],
 });
 await page.evaluate(data=>new Promise<void>((resolve,reject)=>{
  const request=indexedDB.open('football-analyzer-v1');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
   const db=request.result;
   const transaction=db.transaction('snapshots','readwrite');
   transaction.objectStore('snapshots').put({id:'main',data});
   transaction.oncomplete=()=>{db.close();resolve()};
   transaction.onerror=()=>{db.close();reject(transaction.error)};
  };
 }),state);
 await page.goto('/editor/zoom-duration');
 await page.getByLabel('このクリップの元動画を選択',{exact:true}).setInputFiles('tests/fixtures/highlight.webm');
 await page.getByRole('button',{name:'演出付きMP4を書き出す',exact:true}).click();
 await expect(page.getByRole('link',{name:'MP4を保存',exact:true})).toBeVisible({timeout:120000});
 const result=page.locator('.highlight-output video');
 await expect.poll(()=>result.evaluate((video:HTMLVideoElement)=>video.readyState)).toBeGreaterThanOrEqual(2);
 const exportedDuration=await result.evaluate((video:HTMLVideoElement)=>video.duration);
 expect(Math.abs(exportedDuration-duration)).toBeLessThanOrEqual(1/24);
});

for(const selectedEnd of [5.5,12.5])test('MP4 export ends with the last video frame when selecting '+selectedEnd+' seconds',async({page})=>{
 test.setTimeout(180000);
 await page.addInitScript(()=>{
  localStorage.setItem('fa-guide','off');
  localStorage.setItem('fa-team','');
 });
 await page.goto('/');
 await page.locator('main').waitFor();
 const state=emptyState();
 state.matches.push({
  id:'audio-tail',teamId:'',revisionId:'',eventPhases:standardEvents(),
  opponent:'映像の終了',date:'2026-11-15',score:'',format:11,videoName:'',
  studio:[{id:'project',name:'末尾の検証',updatedAt:'2026-11-15',clips:[]}],
 });
 await page.evaluate(data=>new Promise<void>((resolve,reject)=>{
  const request=indexedDB.open('football-analyzer-v1');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
   const db=request.result;
   const transaction=db.transaction('snapshots','readwrite');
   transaction.objectStore('snapshots').put({id:'main',data});
   transaction.oncomplete=()=>{db.close();resolve()};
   transaction.onerror=()=>{db.close();reject(transaction.error)};
  };
 }),state);
 await page.goto('/editor/audio-tail');
 // Synthetic test pattern with 1.5 seconds of video and 12.5 seconds of AAC silence.
 await page.getByLabel('動画を追加',{exact:true}).setInputFiles('tests/fixtures/video-with-audio-tail.mp4');
 await expect(page.locator('.highlight-merge-order summary')).toContainText('12.5秒');
 if(selectedEnd<12.5){
  await page.getByLabel('終了（元映像の秒）',{exact:true}).fill(String(selectedEnd));
  await expect(page.locator('.highlight-merge-order summary')).toContainText('5.5秒');
 }
 await page.getByRole('button',{name:'演出付きMP4を書き出す',exact:true}).click();
 await expect(page.getByRole('link',{name:'MP4を保存',exact:true})).toBeVisible({timeout:120000});
 const result=page.locator('.highlight-output video');
 await expect.poll(()=>result.evaluate((video:HTMLVideoElement)=>video.readyState)).toBeGreaterThanOrEqual(2);
 const duration=await result.evaluate((video:HTMLVideoElement)=>video.duration);
 expect(Math.abs(duration-1.5)).toBeLessThanOrEqual(2/24);
 const distinctFrames=await result.evaluate(async (video:HTMLVideoElement)=>{
  const canvas=document.createElement('canvas');
  canvas.width=160;
  canvas.height=90;
  const context=canvas.getContext('2d')!;
  const sample=async(time:number)=>{
   await new Promise<void>(resolve=>{
    video.addEventListener('seeked',()=>resolve(),{once:true});
    video.currentTime=time;
   });
   context.drawImage(video,0,0,160,90);
   return canvas.toDataURL();
  };
  return await sample(1)!==await sample(1.4);
 });
 expect(distinctFrames).toBe(true);
});

test('paused-frame explanations preserve the freeze, drawing and telop in MP4',async({page})=>{
 test.setTimeout(180000);
 await page.addInitScript(()=>{
  localStorage.setItem('fa-guide','off');
  localStorage.setItem('fa-team','');
 });
 await page.goto('/');
 await page.locator('main').waitFor();
 const state=emptyState();
 state.matches.push({
  id:'freeze-explanation',teamId:'',revisionId:'',eventPhases:standardEvents(),
  opponent:'静止解説',date:'2026-11-15',score:'',format:11,videoName:'',
  studio:[{id:'project',name:'静止解説',updatedAt:'2026-11-15',clips:[{
   id:'clip',sourceId:'freeze-explanation',tagId:'',start:0,end:1.4,speed:1,freeze:0,
   subtitle:'',zoom:1,cx:.5,cy:.5,overlays:[],
  }]}],
 });
 await page.evaluate(data=>new Promise<void>((resolve,reject)=>{
  const request=indexedDB.open('football-analyzer-v1');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
   const db=request.result;
   const transaction=db.transaction('snapshots','readwrite');
   transaction.objectStore('snapshots').put({id:'main',data});
   transaction.oncomplete=()=>{db.close();resolve()};
   transaction.onerror=()=>{db.close();reject(transaction.error)};
  };
 }),state);
 await page.goto('/editor/freeze-explanation');
 await page.getByLabel('このクリップの元動画を選択',{exact:true}).setInputFiles('tests/fixtures/video-with-audio-tail.mp4');
 const preview=page.locator('.highlight-decoder');
 const explain=page.getByRole('button',{name:'この場面を止めて解説',exact:true});
 await expect(explain).toBeEnabled();
 await page.getByRole('button',{name:'クリップを再生',exact:true}).click();
 await expect.poll(()=>preview.evaluate((video:HTMLVideoElement)=>video.currentTime)).toBeGreaterThan(.25);
 await page.getByRole('button',{name:'停止',exact:true}).click();
 const pausedAt=await preview.evaluate((video:HTMLVideoElement)=>video.currentTime);
 await explain.click();
 await expect(page.locator('.highlight-timeline>button')).toHaveCount(3);
 await expect(page.locator('.highlight-timeline>.active')).toContainText('2.0秒');
 await expect.poll(()=>preview.evaluate((video:HTMLVideoElement)=>video.paused)).toBe(true);
 expect(await preview.evaluate((video:HTMLVideoElement)=>video.currentTime)).toBeCloseTo(pausedAt,1);

 // Opening the explanation for the same frame again keeps a single freeze clip.
 await explain.click();
 await expect(page.locator('.highlight-timeline>button')).toHaveCount(3);
 await expect(page.getByLabel('描画ツール',{exact:true})).toHaveValue('arrow');
 const canvas=page.getByLabel('編集映像',{exact:true});
 await canvas.scrollIntoViewIfNeeded();
 const box=(await canvas.boundingBox())!;
 await page.mouse.move(box.x+box.width*.35,box.y+box.height*.35);
 await page.mouse.down();
 await page.mouse.move(box.x+box.width*.65,box.y+box.height*.55,{steps:6});
 await page.mouse.up();

 await page.getByLabel('静止秒数',{exact:true}).fill('3');
 await page.getByRole('button',{name:'テロップを編集',exact:true}).click();
 await page.getByLabel('テロップ文字',{exact:true}).fill('ここでパスコースを確認');
 await page.getByRole('button',{name:'保存',exact:true}).click();
 await expect(page.locator('.save-status')).toContainText('端末に保存済み');
 const savedClips=await page.evaluate(()=>new Promise<import('../src/domain').StudioClip[]>((resolve,reject)=>{
  const request=indexedDB.open('football-analyzer-v1');
  request.onerror=()=>reject(request.error);
  request.onsuccess=()=>{
   const db=request.result;
   const saved=db.transaction('snapshots').objectStore('snapshots').get('main');
   saved.onsuccess=()=>{db.close();resolve(saved.result.data.matches[0].studio[0].clips)};
   saved.onerror=()=>{db.close();reject(saved.error)};
  };
 }));
 const freeze=savedClips.find(clip=>clip.freeze>0)!;
 expect(freeze.freeze).toBe(3);
 expect(freeze.overlays.some(o=>o.drawing.kind==='arrow'&&o.start===0&&o.end===3)).toBe(true);
 expect(freeze.overlays.some(o=>o.role==='telop'&&o.drawing.text==='ここでパスコースを確認'&&o.end===3)).toBe(true);

 await page.getByRole('button',{name:'演出付きMP4を書き出す',exact:true}).click();
 await expect(page.getByRole('link',{name:'MP4を保存',exact:true})).toBeVisible({timeout:120000});
 const result=page.locator('.highlight-output video');
 await expect.poll(()=>result.evaluate((video:HTMLVideoElement)=>video.readyState)).toBeGreaterThanOrEqual(2);
 expect(await result.evaluate((video:HTMLVideoElement)=>video.duration)).toBeCloseTo(4.4,1);
 const differences=await result.evaluate(async (video:HTMLVideoElement,start:number)=>{
  const canvas=document.createElement('canvas');
  canvas.width=160;
  canvas.height=90;
  const ctx=canvas.getContext('2d')!;
  const sample=async (time:number)=>{
   await new Promise<void>(resolve=>{
    video.addEventListener('seeked',()=>resolve(),{once:true});
    video.currentTime=time;
   });
   ctx.drawImage(video,0,0,canvas.width,canvas.height);
   return ctx.getImageData(0,0,canvas.width,canvas.height).data;
  };
  const difference=(a:Uint8ClampedArray,b:Uint8ClampedArray)=>
   a.reduce((sum,value,i)=>sum+Math.abs(value-b[i]),0)/a.length;
  const first=await sample(start+.4);
  const last=await sample(start+2.4);
  const resumed=await sample(Math.min(4.35,start+3.25));
  return {frozen:difference(first,last),resumed:difference(last,resumed)};
 },freeze.start);
 expect(differences.frozen).toBeLessThan(2);
 expect(differences.resumed).toBeGreaterThan(3);
});
