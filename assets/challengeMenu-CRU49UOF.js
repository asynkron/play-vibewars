import{A as e,K as t,P as n,j as r,q as i}from"./index-c4cYirPp.js";import{i as a,n as o,r as s}from"./challenge-DKE0KXe5.js";function c(c,l){let u=a(),d=[{key:`daily`,title:`Daily Island`,type:`Daily`,link:s(u),description:`Everyone starts with the same island, roads and forces. A new island appears at midnight UTC.`,objective:`Win against the medium AI in as few rounds as possible.`,completed:!1},{key:`arcade`,title:`Arcade`,type:`3 battles`,link:o(),description:`Start at Three Crossings. Win to advance to a new battlefield with a fresh force and a stronger opponent.`,objective:`Win all three battles in a row. A loss ends the run.`,completed:!1},...n.map(t=>({key:t.key,title:t.title,type:`1 turn`,link:e(t.key),description:t.message,objective:t.objective,completed:!!r(t.key)}))],f=t(`
        <header class="setup-heading"><h2>Challenges</h2>
            <nav><a href="./">Campaign</a><a href="?screen=skirmish">Skirmish</a></nav>
        </header>
        <nav class="challenge-tools">
            <a href="?screen=workshop">${i(`map`)} Workshop</a>
            <a href="?screen=iron">${i(`medal`)} Iron Line</a>
        </nav>
        <div class="line-stops" role="group" aria-label="Choose challenge"></div>
        <div class="line-dispatch" aria-live="polite"></div>
        <a class="line-deploy">Start challenge ${i(`next`)}</a>`),p=f.querySelector(`.line-stops`),m=f.querySelector(`.line-dispatch`),h=f.querySelector(`.line-deploy`);function g(e){let t=new URL(e.link,location.href);new URL(location.href).searchParams.get(`models`)===`classic`&&t.searchParams.set(`models`,`classic`),c.prepare(t.searchParams.get(`map`));for(let t of p.querySelectorAll(`button`))t.setAttribute(`aria-pressed`,String(t.dataset.challenge===e.key));let n=e.key===`daily`?u+` UTC`:e.key===`arcade`?`Arcade run`:`One-turn puzzle`;m.innerHTML=`<header class="rail-label"><span>${n}</span></header>
            <p>${e.description}</p>
            <div class="dispatch-target">${i(`attack`)} <strong>${e.objective}</strong></div>`,h.href=t.href}d.forEach((e,t)=>{let n=document.createElement(`button`);n.type=`button`,n.dataset.challenge=e.key,n.innerHTML=`<span>${e.completed?i(`check`):`0`+(t+1)}</span>
            <b>${e.title}</b><small>${e.type}</small>`,n.onclick=()=>g(e),p.append(n)}),h.onclick=e=>{e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||(e.preventDefault(),c.deploy(new URL(h.href)))},g(d.find(e=>e.key===l)??d[0]),document.title=`Challenges · VibeWars`,document.body.appendChild(f)}export{c as showChallenges};