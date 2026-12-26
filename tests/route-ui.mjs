import {difficultyOptions} from '../difficulty.js';
async function selectAffix(page,kind){const dungeon=await page.locator('#dungeon').inputValue(),current=Number(await page.locator('#difficulty').inputValue()),choice=difficultyOptions(dungeon).find(c=>c.value!==current&&c.modifiers.includes(kind));assert.ok(choice,'Available '+kind+' difficulty');await page.locator('#difficulty').selectOption(String(choice.value));}
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {spawn} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const server=spawn(process.execPath,['scripts/server.mjs'],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
let browser;
try{
  const origin=await new Promise((resolve,reject)=>{server.stdout.on('data',data=>{const match=String(data).match(/http:\/\/127\.0\.0\.1:\d+/);if(match)resolve(match[0]);});server.on('error',reject);server.on('exit',code=>reject(new Error(`Server exited: ${code}`)));});
  browser=await chromium.launch({channel:'msedge',headless:true});
  for(const url of [origin,pathToFileURL(`${process.cwd()}/local.html`).href]){
    const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(url);await page.locator('#map-loading').waitFor({state:'hidden'});
    await page.locator('#help').click();await page.locator('#help-score').click();
    assert.match(await page.locator('#dialog').innerText(),/difficulty 62/);
    assert.match(await page.locator('#dialog').innerText(),/Ghorn and Witch contribute/);
    await page.locator('#close-dialog').click();
    const save=page.locator('#save-route'),remove=page.locator('#delete-route'),name=page.locator('#route-name');
    const picker=page.locator('#route-picker'),options=page.locator('#route-picker-list [data-pick]');
    assert.ok(await picker.isHidden(),'No quick picker without saved routes');
    assert.equal(await name.inputValue(),'Route 1');assert.ok(await save.isDisabled());assert.ok(await remove.isHidden());
    const marker=page.locator('#markers > g[data-placement]').first(),mobId=await marker.getAttribute('data-placement');
    const mob=()=>page.locator(`#markers > g[data-placement="${mobId}"]`);
    const openMobMenu=()=>mob().press('Shift+F10');
    await openMobMenu();
    const chicken=page.getByRole('menuitemcheckbox',{name:'Chicken',exact:true}),priority=page.getByRole('menuitemcheckbox',{name:'Priority target',exact:true});
    assert.equal(await chicken.getAttribute('aria-checked'),'false');
    assert.equal(await priority.getAttribute('aria-checked'),'false');
    await chicken.click();await openMobMenu();assert.equal(await chicken.getAttribute('aria-checked'),'true');
    assert.equal(await chicken.locator('.enemy-menu-check').textContent(),'✓');
    await priority.click();assert.equal(await mob().locator('.priority-target-ring').count(),1);
    await openMobMenu();assert.equal(await priority.getAttribute('aria-checked'),'true');
    await chicken.click();assert.equal(await mob().locator('.priority-target-ring').count(),1);
    assert.equal(await mob().locator('.chicken-ring').count(),0);
    await mob().dispatchEvent('click');
    await page.locator('.pull-card').first().focus();
    assert.equal(await page.locator('#pull-tooltip .tip-priority').count(),1);
    assert.deepEqual(JSON.parse(await page.locator('#pull-tooltip button').filter({has:page.locator('.tip-priority')}).getAttribute('data-focus-enemies')),[mobId]);
    await page.locator('#pull-tooltip').screenshot({path:'tmp/priority-pull-status.png'});
    await mob().dispatchEvent('pointermove',{clientX:200,clientY:200});
    assert.equal(await page.locator('#tooltip .tip-pack .tip-priority').count(),1);
    await page.locator('#undo').click();
    await save.click();await page.waitForFunction(()=>document.querySelector('#save-route').disabled);
    await page.reload();await page.locator('#map-loading').waitFor({state:'hidden'});
    assert.equal(await mob().locator('.priority-target-ring').count(),1);assert.ok(await save.isDisabled());
    await page.locator('.map-stage').screenshot({path:'tmp/priority-target.png'});
    await openMobMenu();assert.equal(await priority.getAttribute('aria-checked'),'true');
    await priority.click();assert.equal(await mob().locator('.priority-target-ring').count(),0);
    await page.locator('#undo').click();assert.equal(await mob().locator('.priority-target-ring').count(),1);
    await page.locator('#redo').click();assert.equal(await mob().locator('.priority-target-ring').count(),0);
    await remove.click();await page.locator('#restore-saved').waitFor();await page.locator('#close-dialog').click();
    assert.ok(await save.isDisabled());
    assert.equal(await page.locator('.route-heading').count(),0);
    for(const width of [1440,1000,390]){
      await page.setViewportSize({width,height:1000});
      const centers=await page.locator('.pull-list-heading > .eyebrow, #add-pull, #undo, #redo').evaluateAll(es=>es.map(e=>{const r=e.getBoundingClientRect();return r.y+r.height/2;}));
      assert.ok(Math.max(...centers)-Math.min(...centers)<1,'Pull heading controls align vertically');
    }
    await page.setViewportSize({width:1440,height:1000});
    const pulls=page.locator('.pull-card'),selectedPull=page.locator('.pull-card.selected');
    await selectedPull.locator('.pull-delete').click();
    assert.equal(await pulls.count(),0,'Deleting the only pull leaves the list empty');
    await page.locator('#undo').click();
    assert.equal(await selectedPull.count(),1);
    await page.locator('#add-pull').click();assert.ok(await save.isEnabled());
    await page.locator('#undo').click();assert.ok(await save.isDisabled());
    await page.locator('#redo').click();await page.locator('#add-pull').click();
    const secondId=await pulls.nth(1).getAttribute('data-pull'),thirdId=await pulls.nth(2).getAttribute('data-pull');
    await pulls.first().locator('.pull-delete').click();
    assert.equal(await selectedPull.getAttribute('data-pull'),thirdId,'Deleting an earlier pull preserves the selection');
    await page.locator('#undo').click();
    await selectedPull.locator('.pull-delete').click();
    assert.equal(await selectedPull.getAttribute('data-pull'),secondId,'Deleting the active third pull selects the second');
    await page.locator('#undo').click();
    await pulls.nth(1).locator('.pull-name').click();
    await selectedPull.locator('.pull-delete').click();
    assert.equal(await selectedPull.getAttribute('data-pull'),thirdId,'Deleting the active middle pull selects its successor');
    await page.locator('#undo').click();
    await save.click();await page.waitForFunction(()=>document.querySelector('#save-route').disabled);assert.ok(await save.isDisabled());assert.ok(await remove.isVisible());
    await name.fill('Renamed');assert.ok(await save.isEnabled());
    await name.press('Tab');await page.locator('#undo').click();assert.ok(await save.isDisabled());
    await selectAffix(page,'ghorn');
    await page.locator('[data-placement]').first().dispatchEvent('click');
    assert.equal(await page.locator('#ghorn').getAttribute('aria-pressed'),'true');
    assert.ok(await save.isEnabled());await save.click();await page.waitForFunction(()=>document.querySelector('#save-route').disabled);
    await page.reload();await page.locator('#map-loading').waitFor({state:'hidden'});
    assert.ok(await save.isDisabled(),'Saved state remains clean after reload');
    await page.locator('[data-tool="line"]').click();
    const map=await page.locator('#map').boundingBox();
    await page.mouse.click(map.x+map.width*.4,map.y+map.height*.4);
    await page.mouse.click(map.x+map.width*.6,map.y+map.height*.6);
    assert.equal(await page.locator('#drawings > g').count(),1);assert.ok(await save.isEnabled());
    await save.click();await page.waitForFunction(()=>document.querySelector('#save-route').disabled);assert.ok(await save.isDisabled(),'Saved drawings compare by content');
    await page.reload();await page.locator('#map-loading').waitFor({state:'hidden'});assert.ok(await save.isDisabled());
    await page.locator('.sidebar').screenshot({path:'tmp/route-sidebar.png'});
    await page.locator('#clear-route').click();
    assert.equal(await page.locator('#pull-count').textContent(),'0');assert.equal(await page.locator('#drawings > g').count(),0);
    assert.equal(await page.locator('#ghorn').getAttribute('aria-pressed'),'true');assert.ok(await save.isEnabled());
    await page.locator('#undo').click();assert.equal(await page.locator('#pull-count').textContent(),'3');assert.equal(await page.locator('#drawings > g').count(),1);assert.ok(await save.isDisabled());
    await page.locator('#redo').click();await save.click();await page.waitForFunction(()=>document.querySelector('#save-route').disabled);assert.ok(await save.isDisabled());
    await page.reload();await page.locator('#map-loading').waitFor({state:'hidden'});assert.equal(await page.locator('#pull-count').textContent(),'0');assert.ok(await save.isDisabled());
    await page.locator('[data-placement]').first().dispatchEvent('click');assert.equal(await page.locator('#pull-count').textContent(),'1');assert.ok(await save.isEnabled());
    await save.click();await page.waitForFunction(()=>document.querySelector('#save-route').disabled);await remove.click();await page.locator('#restore-saved').waitFor();assert.ok(await remove.isHidden());assert.ok(await save.isEnabled());
    const {buildId}=JSON.parse(fs.readFileSync('data/manifest.json'));
    const bookmarkCount=await page.evaluate(build=>new Promise((resolve,reject)=>{
      const request=indexedDB.open('fellowship-route-together-'+build);
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result;
        if(!db.objectStoreNames.contains('bookmarks')){
          db.close();
          reject(new Error('Missing bookmarks store for build '+build));
          return;
        }
        const count=db.transaction('bookmarks').objectStore('bookmarks').count();
        count.onsuccess=()=>resolve(count.result);
        count.onerror=()=>reject(count.error);
        db.close();
      };
    }),buildId);
    assert.equal(bookmarkCount,0);
    await page.locator('#restore-saved').click();await page.locator('#close-dialog').click();assert.ok(await remove.isVisible());assert.ok(await save.isDisabled());
    await page.locator('#new-route').click();await page.waitForFunction(n=>document.querySelector('#route-name').value==='Route '+n,2);assert.equal(await name.inputValue(),'Route 2');assert.ok(await save.isDisabled());assert.ok(await remove.isHidden());
    await page.locator('#new-route').click();await page.waitForFunction(n=>document.querySelector('#route-name').value==='Route '+n,3);assert.equal(await name.inputValue(),'Route 3');
    await page.reload();await page.locator('#map-loading').waitFor({state:'hidden'});
    await page.locator('#new-route').click();await page.waitForFunction(n=>document.querySelector('#route-name').value==='Route '+n,4);assert.equal(await name.inputValue(),'Route 4');
    const prompt=page.locator('#route-save-dialog'),dungeon=page.locator('#dungeon'),original=await dungeon.inputValue();
    const openRoute=async title=>{
      await page.locator('#library').click();
      await page.locator('.library-item').filter({has:page.getByText(title,{exact:true})}).locator('[data-load]').click();
    };
    const restored=async(title='Keep this',pulls='2')=>{
      await page.waitForFunction(title=>document.querySelector('#route-name').value===title,title);
      assert.equal(await page.locator('#pull-count').textContent(),pulls);
      assert.ok(await save.isDisabled());
    };
    await name.fill('Keep this');await page.locator('#add-pull').click();
    await page.locator('#new-route').click();await page.locator('#route-save-cancel').click();
    assert.equal(await name.inputValue(),'Keep this');assert.ok(await save.isEnabled());assert.ok(await remove.isHidden());
    await page.locator('#new-route').click();await page.locator('#route-save-confirm').click();
    await page.waitForFunction(()=>document.querySelector('#route-name').value!=='Keep this');
    await openRoute('Keep this');await restored();

    // Discard must not leave the autosaved edits visible when reopening a bookmark.
    await name.fill('Accidental rename');await page.locator('#add-pull').click();
    await page.evaluate(()=>{
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        if(this.name!=='bookmarks')return put.apply(this,args);
        IDBObjectStore.prototype.put=put;
        throw new Error('Bookmark unavailable');
      };
    });
    await openRoute('Route 1');await page.locator('#route-save-confirm').click();
    await page.locator('#library-error').waitFor();
    assert.equal(await name.inputValue(),'Accidental rename');assert.ok(await save.isEnabled());
    await page.locator('.library-item').filter({hasText:'Route 1'}).locator('[data-load]').click();
    await page.locator('#route-save-discard').click();
    await page.waitForFunction(()=>document.querySelector('#route-name').value==='Route 1');
    await page.reload();await page.locator('#map-loading').waitFor({state:'hidden'});
    await openRoute('Keep this');await restored();
    await page.locator('#add-pull').click();
    await page.locator('#new-route').click();await prompt.waitFor();
    await page.keyboard.press('n'); // Editor shortcuts must not change the route behind a modal.
    await page.keyboard.press('Escape');
    await prompt.waitFor({state:'hidden'});
    await page.waitForFunction(id=>document.querySelector('#dungeon').value===id,original);
    assert.equal(await page.locator('#pull-count').textContent(),'3');
    await dungeon.selectOption('Level.ID.ElfMines');
    await page.waitForFunction(()=>document.querySelector('#route-name').value!=='Keep this');
    assert.ok(await prompt.isHidden());
    await name.fill('Temporary draft');await page.locator('#add-pull').click();
    await dungeon.selectOption(original);
    await page.waitForFunction(()=>document.querySelector('#route-name').value==='Keep this');
    assert.equal(await page.locator('#pull-count').textContent(),'3');
    assert.ok(await save.isEnabled());assert.ok(await prompt.isHidden());
    await page.reload();await page.locator('#map-loading').waitFor({state:'hidden'});
    await dungeon.selectOption('Level.ID.ElfMines');
    await page.waitForFunction(()=>document.querySelector('#route-name').value==='Temporary draft');
    assert.equal(await page.locator('#pull-count').textContent(),'2');
    assert.ok(await save.isEnabled());assert.ok(await remove.isHidden());
    // Opening a different route here would overwrite the draft left on the first map.
    await openRoute('Route 1');await prompt.waitFor();
    assert.match(await page.locator('#route-save-title').textContent(),/Keep this/);
    await page.locator('#route-save-cancel').click();await page.locator('#close-dialog').click();
    assert.equal(await name.inputValue(),'Temporary draft');
    await dungeon.selectOption(original);
    await page.waitForFunction(()=>document.querySelector('#route-name').value==='Keep this');
    assert.equal(await page.locator('#pull-count').textContent(),'3');
    await page.locator('#library').click();
    assert.deepEqual((await page.locator('.library-item strong').allTextContents()).sort(),['Keep this','Route 1']);
    const savedItem=page.locator('.library-item').filter({hasText:'Keep this'});
    assert.match(await savedItem.textContent(),/2 pulls/,'Browsing must not overwrite the manual save');
    await page.locator('.library-item').filter({hasText:'Route 1'}).locator('[data-load]').click();
    await page.locator('#route-save-discard').click();
    await restored('Route 1','1');await openRoute('Keep this');await restored();
    // Editing a restored copy must continue to update the same library entry.
    await name.fill('Updated');await page.locator('#add-pull').click();
    await save.click();await page.waitForFunction(()=>document.querySelector('#save-route').disabled);
    await page.reload();await page.locator('#map-loading').waitFor({state:'hidden'});
    await restored('Updated','3');
    await openRoute('Route 1');await restored('Route 1','1');
    await openRoute('Updated');await restored('Updated','3');
    await page.locator('#library').click();
    assert.deepEqual((await page.locator('.library-item strong').allTextContents()).sort(),['Route 1','Updated']);
    await page.locator('#close-dialog').click();

    // Save in reverse numeric order on a dungeon that sorts after the first one.
    await dungeon.selectOption('Level.ID.ElfMines');
    await page.waitForFunction(()=>document.querySelector('#route-name').value==='Temporary draft');
    await name.fill('Variant 10');await save.click();
    await page.waitForFunction(()=>document.querySelector('#save-route').disabled);
    await page.locator('#new-route').click();
    await page.waitForFunction(()=>document.querySelector('#route-name').value!=='Variant 10');
    await name.fill('Variant 2');await save.click();
    await page.waitForFunction(()=>document.querySelector('#save-route').disabled);

    await picker.click();
    assert.equal(await options.count(),2,'The picker only lists this dungeon');
    assert.match(await options.first().textContent(),/Variant 2/);
    assert.match(await options.last().textContent(),/Variant 10/);
    assert.equal(await options.first().getAttribute('aria-current'),'true');
    await page.keyboard.press('ArrowDown');
    assert.ok(await options.first().evaluate(b=>b===document.activeElement));
    await page.keyboard.press('Escape');
    assert.equal(await picker.getAttribute('aria-expanded'),'false');
    assert.ok(await picker.evaluate(b=>b===document.activeElement));
    await picker.click();
    await page.locator('#route-picker-all').click();
    assert.ok(await page.locator('#route-picker-list').isHidden());
    const groups=page.locator('.library-group'),search=page.locator('#library-search');
    const visibleTitles=()=>page.locator('.library-item:visible strong').allTextContents();
    assert.deepEqual(await groups.evaluateAll(nodes=>nodes.map(group=>group.open)),[true,false]);
    assert.match(await groups.first().locator('summary').textContent(),/Godfall Quarry/);
    assert.deepEqual(await visibleTitles(),['Variant 2','Variant 10']);
    const searchTop=(await search.boundingBox()).y;
    await groups.last().locator('summary').click();
    assert.deepEqual(await visibleTitles(),['Variant 2','Variant 10','Route 1','Updated']);
    await groups.last().locator('summary').click();
    await search.fill('ciTH');
    assert.deepEqual(await visibleTitles(),['Route 1','Updated']);
    await search.fill('ciTH  vARiant');
    assert.deepEqual(await visibleTitles(),[]);
    assert.equal(await page.locator('#library-count').textContent(),'0 / 4');
    assert.equal((await search.boundingBox()).y,searchTop,'Filtering should keep the search field in place');
    await search.fill('variant 10');
    assert.deepEqual(await visibleTitles(),['Variant 10']);
    await page.locator('.library-item:visible [data-remove]').click();
    await page.locator('#restore-saved').waitFor();
    assert.match(await page.locator('#dialog-content').textContent(),/Variant 10/,'Delete uses the filtered route identity');
    await page.locator('#restore-saved').click();await search.waitFor();
    assert.equal(await search.inputValue(),'variant 10');
    assert.deepEqual(await visibleTitles(),['Variant 10']);
    await page.locator('#close-dialog').click();

    await page.locator('#add-pull').click();
    const pickTen=options.filter({hasText:'Variant 10'});
    await picker.click();await pickTen.click();await page.locator('#route-save-cancel').click();
    assert.equal(await name.inputValue(),'Variant 2');assert.ok(await save.isEnabled());
    if(await pickTen.isHidden())await picker.click();
    await pickTen.click();await page.locator('#route-save-discard').click();
    await restored('Variant 10','2');
    await picker.click();await options.filter({hasText:'Variant 2'}).click();await restored('Variant 2','1');
    await page.locator('#library').click();await search.fill('ciTH  UPda');
    assert.deepEqual(await visibleTitles(),['Updated']);
    await page.locator('.library-item:visible [data-load]').click();await restored('Updated','3');
    assert.equal(await dungeon.inputValue(),original);

    // Reopening the current solo bookmark can discard changes to its working copy.
    await page.locator('#add-pull').click();await picker.click();
    await page.locator('[data-pick][aria-current=true]').click();
    await page.locator('#route-save-discard').click();
    await page.waitForFunction(()=>document.querySelector('#pull-count').textContent==='3');
    await restored('Updated','3');

    // Saving a destination draft takes effect even if the second prompt is cancelled.
    await name.fill('Renamed draft');await name.blur();
    await dungeon.selectOption('Level.ID.ElfMines');await restored('Variant 2','1');
    await page.locator('#add-pull').click();
    await page.locator('#library').click();await search.fill('ciTH');
    await page.locator('.library-item').filter({hasText:'Route 1'}).locator('[data-load]').click();
    await page.locator('#route-save-confirm').click();
    await page.locator('#route-save-cancel').click();
    await page.getByText('Renamed draft',{exact:true}).waitFor();
    assert.deepEqual(await visibleTitles(),['Renamed draft','Route 1']);
    assert.equal(await name.inputValue(),'Variant 2');assert.ok(await save.isEnabled());
    assert.deepEqual(errors,[]);await context.close();
  }
  console.log('Route UI checks passed in server and local modes: layout, naming, save state, clear/undo/reload, deletion/restore, library search, quick switching, save/discard/cancel.');
}finally{await browser?.close();server.kill();}
