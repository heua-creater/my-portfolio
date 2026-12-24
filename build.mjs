import {mkdir,readFile,writeFile,cp} from 'node:fs/promises';
import {build} from 'esbuild';
const out='dist/server';
await mkdir(out,{recursive:true});
const [original,panel]=await Promise.all([readFile('index.html','utf8'),readFile('private-panel.html','utf8')]);
const portfolio=original
  .replace('</nav>','<a href="#private">비공개 영역</a></nav>')
  .replace('</main>',panel+'</main>')
  .replace('</body>','<script type="module" src="/passkeys.js"></script></body>');
const browser=await build({entryPoints:['passkeys.mjs'],bundle:true,write:false,format:'esm'});
await build({
  entryPoints:['worker.mjs'],bundle:true,format:'esm',platform:'browser',outfile:out+'/index.js',
  plugins:[{name:'portfolio-assets',setup(builder){
    builder.onResolve({filter:/^\.\/assets\.mjs$/},()=>({path:'assets',namespace:'inline'}));
    builder.onLoad({filter:/.*/,namespace:'inline'},()=>({contents:'export const portfolio='+JSON.stringify(portfolio)+';export const client='+JSON.stringify(browser.outputFiles[0].text)+';'}));
  }}]
});
await cp('drizzle',out+'/drizzle',{recursive:true});
