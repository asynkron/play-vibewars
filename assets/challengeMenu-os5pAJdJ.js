import{t as e}from"./hudIcons-DTpe-pEq.js";import{T as t,g as n,h as r,y as i}from"./index-DVZtso7O.js";import{i as a,n as o,r as s}from"./challenge-DKE0KXe5.js";function c(c,l){let u=a(),d=[{key:`daily`,title:`Daily Island`,type:`Daily`,link:s(u),description:`Everyone starts with the same island, roads and forces. A new island appears at midnight UTC.`,objective:`Win against the medium AI in as few rounds as possible.`,completed:!1},{key:`arcade`,title:`Arcade`,type:`3 battles`,link:o(),description:`Start at Three Crossings. Win to advance to a new battlefield with a fresh force and a stronger opponent.`,objective:`Win all three battles in a row. A loss ends the run.`,completed:!1},...i.map(e=>({key:e.key,title:e.title,type:`1 turn`,link:r(e.key),description:e.message,objective:e.objective,completed:!!n(e.key)}))],f=t(`
        <header class="setup-heading"><h2>Challenges</h2>
            <nav><a href="./">Campaign</a><a href="?screen=skirmish">Skirmish</a></nav>
        </header>
        <nav class="challenge-tools">
            <a href="?screen=workshop">${e(`map`)} Workshop</a>
            <a href="?screen=iron">${e(`medal`)} Iron Line</a>
        </nav>
        <div class="line-stops" role="group" aria-label="Choose challenge"></div>
        <div class="line-dispatch" aria-live="polite"></div>
        <a class="line-deploy">Start challenge ${e(`next`)}</a>`),p=f.querySelector(`.line-stops`),m=f.querySelector(`.line-dispatch`),h=f.querySelector(`.line-deploy`);function g(t){let n=new URL(t.link,location.href);new URL(location.href).searchParams.get(`models`)===`classic`&&n.searchParams.set(`models`,`classic`),c.prepare(n.searchParams.get(`map`));for(let e of p.querySelectorAll(`button`))e.setAttribute(`aria-pressed`,String(e.dataset.challenge===t.key));let r=t.key===`daily`?u+` UTC`:t.key===`arcade`?`Arcade run`:`One-turn puzzle`;m.innerHTML=`<header class="rail-label"><span>${r}</span></header>
            <p>${t.description}</p>
            <div class="dispatch-target">${e(`attack`)} <strong>${t.objective}</strong></div>`,h.href=n.href}d.forEach((t,n)=>{let r=document.createElement(`button`);r.type=`button`,r.dataset.challenge=t.key,r.innerHTML=`<span>${t.completed?e(`check`):`0`+(n+1)}</span>
            <b>${t.title}</b><small>${t.type}</small>`,r.onclick=()=>g(t),p.append(r)}),h.onclick=e=>{e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey||(e.preventDefault(),c.deploy(new URL(h.href)))},g(d.find(e=>e.key===l)??d[0]),document.title=`Challenges · VibeWars`,document.body.appendChild(f)}export{c as showChallenges};