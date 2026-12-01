import {chromium} from 'playwright-core'
import fs from 'node:fs'
import assert from 'node:assert/strict'
const source=fs.readFileSync('ios/AIPlanner/PlannerWebView.swift','utf8')
const snapshot=source.split('private var snapshotScript: String { """')[1].split('""" }')[0].replaceAll('\\\\','\\')
const browser=await chromium.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true})
try{
 const page=await browser.newPage();await page.goto('about:blank')
 const read=async html=>{await page.setContent('<textarea></textarea><article><div data-message-author-role="assistant">'+html+'</div><button aria-label="Read aloud"></button></article>');return page.evaluate(code=>{window.__plannerComposer=()=>document.querySelector('textarea');return eval(code).text},snapshot)}
 let text=await read('<p>Yes—verified both:</p><ul><li>School: <a href="mailto:school@example.com">school@example.com</a></li><li>Personal: <a href="mailto:personal@example.com">personal@example.com</a></li></ul><p>I read message headers in each.</p>')
 assert.match(text,/both:\n/);assert.match(text,/- School: \[school@example.com\]\(<mailto:school@example.com>\)/);assert.match(text,/\n- Personal:/);assert.match(text,/\n\nI read message headers/);assert(!text.includes('both:School'))
 text=await read('<p>Recovery: <strong>60%</strong></p><p>HRV: 87.8 ms</p><p>Resting heart rate: 51 bpm</p>');assert.match(text,/60%\*\*\n\n/);assert.match(text,/HRV: 87.8 ms\n\n/)
 text=await read('<p>Example:</p><pre><code class="language-python">if ready:\n    save()\n\n    finish()</code></pre>');assert(text.includes('```python\nif ready:\n    save()\n\n    finish()\n```'))
 text=await read('<table><thead><tr><th>Metric</th><th>Value</th></tr></thead><tbody><tr><td>Recovery</td><td>60%</td></tr><tr><td>HRV</td><td>87.8 ms</td></tr></tbody></table>');assert.match(text,/\| Metric \| Value \|\n\| --- \| --- \|/);assert.match(text,/\| Recovery \| 60% \|\n\| HRV \| 87.8 ms \|/)
 text=await read('PLANNER_TOOL_REQUEST<pre><code class="language-json">'+JSON.stringify({turn:'test',calls:[{id:'one',name:'planner_memory_read',arguments:{query:'line\\nquote"'}}]})+'</code></pre>END_PLANNER_TOOL_REQUEST');assert.equal(JSON.parse(text.match(/PLANNER_TOOL_REQUEST\s*([\s\S]*?)END_PLANNER_TOOL_REQUEST/)[1].trim()).calls[0].arguments.query,'line\\nquote"')
 console.log('PASS: provider paragraphs, lists, links, tables, emphasis, code indentation and verbatim tool JSON preserved')
}finally{await browser.close()}
