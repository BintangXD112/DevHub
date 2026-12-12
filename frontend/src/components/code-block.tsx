"use client";

import { useEffect, useState } from "react";
import { createHighlighter, type Highlighter } from "shiki";
let highlighterPromise: Promise<Highlighter> | undefined;
const aliases: Record<string,string>={typescript:"ts",javascript:"js",golang:"go",shell:"bash",powershell:"powershell",dockerfile:"docker",luau:"lua",text:"txt",plain:"txt"};
export function CodeBlock({ code, language }: { code: string; language: string }) { const [html,setHtml]=useState(""); const lang=aliases[language.toLowerCase()]??language.toLowerCase(); useEffect(()=>{let active=true;const supported=["ts","js","go","rust","php","python","sql","bash","powershell","docker","yaml","json","lua","txt","html","css"];const safeLang=supported.includes(lang)?lang:"txt";highlighterPromise??=createHighlighter({themes:["github-dark-default"],langs:supported});void highlighterPromise.then(h=>{if(active)setHtml(h.codeToHtml(code,{lang:safeLang,theme:"github-dark-default"}));}).catch(()=>{if(active)setHtml("");});return()=>{active=false};},[code,lang]);return <div className="max-h-[65vh] overflow-auto text-xs leading-5 [&_pre]:min-w-max [&_pre]:p-4 [&_code]:font-mono">{html?<div dangerouslySetInnerHTML={{__html:html}}/>:<pre className="min-w-max p-4"><code>{code}</code></pre>}</div>; }
