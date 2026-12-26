// Match JSON semantics while ignoring object-key order (including JSONB reads).
export function canonicalJson(value:unknown){
 return JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item)
}
