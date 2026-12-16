import { timeout as captainRequestTimeout } from 'rxjs';
import { Component, OnInit, OnDestroy, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { AdminAccessService } from '../../services/admin-access.service';
import { AppConfigService } from '../../services/app-config.service';
interface Participant { id:string; registrationId:string|null; name:string; phone:string; cancelled:boolean; grade?:number|null; historicalRank?:number|null; style?:string; preference?:string; description?:string; }
interface Team { id:string; name:string; logo:string; playerIds:string[]; captainRank?:number; }
interface Match {type:string;a:string[];b:string[];venue:number;wave:number;scoreA:number|null;scoreB:number|null;accessToken?:string;boardScores?:{a:number;b:number}[];}
interface Round {number:number;encounters:{a:string;b:string|null;matches:Match[]}[];}
interface DraftRow {row:number;name:string;grade:string;team:string;priority:string;rank:string;phone:string;}
interface DraftSheet {rows:DraftRow[];registrations:Participant[];}
interface EventSetup { lineupLocks?:string[]; teamsLocked?:boolean; openDraft?:boolean;overrideCaptain?:number; draftGrade?:number; draftPaused?:boolean; draftHistory?:{grade:number;teamId:string;playerId:string;time:string;randomBatch?:string}[]; captainDraft?:boolean; id?:string; version?:number; sourceTournamentId:string; name:string; date:string; teamSize:number; srrRounds:number; knockoutRounds:number; singles:number; doubles:number; boards:number; duration:number; rankingRule:string; pairingMode?:string; participants:Participant[]; teams?:Team[]; rounds?:Round[]; knockouts?:Round[]; seeds?:string[]; }
@Component({standalone:true,imports:[CommonModule,FormsModule],template:`
<ng-template #groupEditor let-place><ng-container *ngIf="!started && !draft.teamsLocked && draft.teamSize>2 && movable.length">

<button *ngIf="editorPlace!==place" (click)="closeGroups();editorPlace=place;groupNotice='';teamError=''">Edit player groups</button>
<div class="group-edit" *ngIf="editorPlace===place">
<p>Move or swap unassigned players. Existing picks stay in place.</p>
<p class="problem" *ngIf="(moveId && !moving) || (exchange && !validMove && !busy)">A selection is no longer available. Choose again.</p>
<div class="fields">
<label>Unassigned player<select [ngModel]="moveId" (ngModelChange)="moveId=$event;destination=0;exchange=''">
<option value="">Choose player</option><option *ngFor="let p of movable" [value]="p.id">G{{p.grade}} · {{p.name}}</option></select></label>
<label>Move to<select [ngModel]="destination" (ngModelChange)="destination=$event;exchange=''" [disabled]="!moving">
<option [ngValue]="0">Choose group</option><option *ngFor="let g of destinations" [ngValue]="g">G{{g}} ({{gradeCount(g)}} players)</option></select></label>
<label>Swap with<select [(ngModel)]="exchange" [disabled]="!destination">
<option value="">Move only</option><option *ngFor="let p of partners" [value]="p.id">{{p.name}}</option></select></label>
</div>
<ng-container *ngIf="moving as p">
<p *ngIf="destination">After change · G{{p.grade}} ({{gradeCount(p.grade || 0)-(exchange?0:1)}}) · G{{destination}} ({{gradeCount(destination)+(exchange?0:1)}})</p>
<p *ngIf="destination && shortGroup" class="problem">G{{p.grade}} needs a replacement. {{draft.draftGrade?'Choose a swap player.':'Swap players or refill the group before drafting.'}}</p>
</ng-container>
<div class="draft-actions"><button [disabled]="!validMove" (click)="applyGroup()">{{exchange?'Swap players':'Move player'}}</button>
<button (click)="closeGroups()">Cancel</button></div>
<p class="problem" role="alert" *ngIf="teamError">{{teamError}}</p>
</div></ng-container>
<p role="status" *ngIf="groupNotice">{{groupNotice}}</p>
</ng-template>
<section class="te"><h1>Team Event <small>30.8Tm</small></h1><p>Event setup, participant pool & team formation</p>
<div *ngIf="message" [class.problem]="messageError" role="status" class="notice">{{message}}</div>
<div class="panel"><button (click)="newEvent()" [disabled]="busy">New Team Event</button> <button (click)="load()" [disabled]="busy">Refresh</button>
<label>Continue existing event<select [ngModel]="draft.id || ''" (ngModelChange)="open($event)" [disabled]="busy"><option value="">New event</option><option *ngFor="let e of events" [value]="e.id">{{e.name}} — {{e.date}}</option></select></label></div>
<div class="panel execution" *ngIf="draft.id"><h2>Tournament Execution</h2>
<div class="tabs"><button *ngFor="let tab of ['SRR Rounds','Scores','Standings','Brackets','Results']" [class.primary]="view===tab" (click)="view=tab">{{tab}}</button></div>
<div *ngIf="!kos.length"><ng-container *ngIf="roster.length>=2">
<p>{{roster.length}} teams · {{draft.srrRounds}} SRR rounds · {{draft.knockoutRounds}} knockout rounds · {{draft.pairingMode==='REPEAT'?'Repeats allowed':draft.pairingMode==='FLEXIBLE'?'Flexible pairings':'Strict pairings'}}</p>
<p class="problem" role="alert" *ngIf="roundWarning">{{roundWarning}}</p>
<button *ngIf="!editingRounds" [disabled]="busy" (click)="editRounds()">Edit rounds and pairing policy</button>
<div class="panel" *ngIf="editingRounds">
<label>SRR pairing policy<select [ngModel]="roundPolicy" (ngModelChange)="changePolicy($event)"><option value="STRICT">Strict — no repeats</option><option value="FLEXIBLE">Flexible — repeats if necessary</option><option value="REPEAT">Repeat allowed</option></select></label>
<p [class.problem]="!validRoundEdit">{{rangeText(roundPolicy)}}</p>
<div class="fields">
<label>SRR rounds<select [(ngModel)]="newSrr"><option *ngFor="let n of srrOptions" [ngValue]="n">{{n}}</option></select></label>
<label>Knockout rounds<select [(ngModel)]="newKo"><option *ngFor="let n of koOptions" [ngValue]="n">{{n}} (top {{power(n)}})</option></select></label>
</div>
<label *ngIf="!started">Lineup rule<select [(ngModel)]="newRanking"><option value="FLEXIBLE">Flexible</option><option value="STRICT">Same rank</option></select></label>
<div class="draft-actions"><button class="primary" [disabled]="busy || !validRoundEdit" (click)="saveRounds()">Save round settings</button>
<button [disabled]="busy" (click)="editingRounds=false">Cancel</button></div>
</div></ng-container></div><p *ngIf="message" [class.problem]="messageError" role="status">{{message}}</p><h3 *ngIf="champion">Tournament Completed — {{teamName(champion)}}</h3>
<button *ngIf="rounds.length<draft.srrRounds" class="primary" (click)="generate()" [disabled]="busy || !ready || !roundComplete || editingRounds || invalidSrr || draft.rankingRule==='CUSTOM'">Generate SRR Round {{rounds.length+1}}</button>
<button *ngIf="rounds.length===draft.srrRounds && kos.length<effectiveKO" class="primary" (click)="generateKO()" [disabled]="busy || editingRounds || !roundComplete || !koReady">Generate {{stage(kos.length+1)}}</button>
<div class="tabs"><button *ngFor="let r of kos.slice().reverse()" [class.primary]="selectedKO && selectedRound===r.number" (click)="choose(r.number,true)">{{stage(r.number)}}</button><button *ngFor="let r of rounds.slice().reverse()" [class.primary]="!selectedKO && selectedRound===r.number" (click)="choose(r.number,false)">SRR {{r.number}}</button></div>
<div *ngIf="view==='SRR Rounds' || view==='Scores' || view==='Results'"><ng-container *ngFor="let r of selectedRounds;trackBy:trackRank"><h3>{{selectedKO?stage(r.number):'SRR Round '+r.number}}</h3><article class="teamcard encounter" *ngFor="let x of r.encounters;let ei=index;trackBy:trackRank"><h4><img *ngIf="logo(x.a)" [src]="logo(x.a)"> {{teamName(x.a)}} vs {{x.b?teamName(x.b):'BYE'}} <img *ngIf="x.b && logo(x.b)" [src]="logo(x.b)"></h4>
<p role="status" *ngIf="x.b && !x.matches.length">
 {{teamName(x.a)}} — {{draft.lineupLocks?.includes(x.a)?'Locked':'Pending'}} ·
 {{teamName(x.b)}} — {{draft.lineupLocks?.includes(x.b)?'Locked':'Pending'}}
</p>
<ng-container *ngIf="x.b && !x.matches.length && !selectedKO && editable(r) && draft.captainDraft && draft.teamsLocked && view!=='Results'">
<div class="draft-actions">
<ng-container *ngFor="let tid of [x.a,x.b]">
<button *ngIf="tid && !draft.lineupLocks?.includes(tid)" [disabled]="busy" (click)="beginLineup(tid,r.number)">Set lineup · {{teamName(tid)}}</button>
</ng-container>
</div>
<ng-container *ngIf="adminOrder as edit">
<section class="group-edit" *ngIf="edit.event===draft.id && edit.round===r.number && (edit.team===x.a || edit.team===x.b) && !draft.lineupLocks?.includes(edit.team)">
<h4>{{teamName(edit.team)}} · SRR {{edit.round}}</h4>
<p>{{draft.rankingRule==='STRICT'?'Same rank order is required. Review before locking.':'Select another player to swap positions, or shuffle the whole lineup.'}}</p>
<div class="fields">
<label *ngFor="let pos of edit.order;let i=index;trackBy:trackRank">{{adminSlot(i)}}
<select [ngModel]="pos" (ngModelChange)="swapAdmin(i,$event)" [disabled]="busy || draft.rankingRule==='STRICT'">
<option *ngFor="let pid of edit.ids;let j=index" [ngValue]="j">G{{j+1}} · {{draftPlayer(pid)}}</option>
</select></label></div>
<div class="draft-actions">
<button *ngIf="draft.rankingRule!=='STRICT'" [disabled]="busy" (click)="shuffleAdmin()">Shuffle players</button>
<button [disabled]="busy" (click)="lockAdmin()">Lock lineup</button>
<button [disabled]="busy" (click)="adminOrder=null">Cancel</button>
</div>
<p *ngIf="edit.error" class="problem" role="alert">{{edit.error}}</p>
</section></ng-container></ng-container>
<div *ngFor="let m of x.matches;let mi=index" class="panel"><b>{{m.type}} · Venue #{{m.venue}} · Wave {{m.wave}}</b><p>{{playerNames(m.a)}} vs {{playerNames(m.b)}}</p><p>{{m.scoreA==null?'Pending':m.scoreA+' – '+m.scoreB}}</p><div *ngIf="(view==='Scores' || view==='SRR Rounds') && editable(r)"><div class="fields"><input type="number" min="0" max="25" #a [value]="m.scoreA??''" placeholder="Team A score"><input type="number" min="0" max="25" #b [value]="m.scoreB??''" placeholder="Team B score"></div><button class="primary" [disabled]="busy" (click)="score(ei,mi,a.value,b.value)">Save final score</button> <button [disabled]="busy" (click)="makeLink(ei,mi)">{{m.accessToken?'Refresh score link':'Create mobile score link'}}</button><div *ngIf="m.accessToken"><input readonly [value]="mobileLink(m.accessToken)" #linkInput (click)="linkInput.select()"><button (click)="copyLink(m.accessToken)">Copy link</button></div><p *ngIf="m.boardScores?.length as boardCount">Saved boards: {{boardCount}}</p></div></div></article></ng-container></div>
<div *ngIf="view==='Standings'"><h3>SRR standings</h3><table><tr><th>Rank</th><th>Team</th><th>TW</th><th>MW</th><th>CD</th></tr><tr *ngFor="let t of standings;let i=index"><td>{{i+1}}</td><td>{{t.name}}</td><td>{{t.w}}</td><td>{{t.m}}</td><td>{{t.pd}}</td></tr></table></div>
<div *ngIf="view==='Brackets'"><h3>Champions bracket</h3><p *ngIf="!kos.length">Generate knockouts after SRR.</p><div class="bracket"><div class="column" *ngFor="let r of kos"><h4>{{stage(r.number)}}</h4><button class="pair" *ngFor="let x of r.encounters" (click)="choose(r.number,true);view='Scores'"><span [class.winner]="winner(x)===x.a"><img *ngIf="logo(x.a)" [src]="logo(x.a)"> {{seed(x.a)}} {{teamName(x.a)}} · {{wins(x,true)}}</span><span [class.winner]="winner(x)===x.b"><img *ngIf="x.b && logo(x.b)" [src]="logo(x.b)"> {{seed(x.b)}} {{x.b?teamName(x.b):''}} · {{wins(x,false)}}</span></button></div></div></div></div><div class="setup" [class.reverse]="started"><div class="panel"><button (click)="configOpen=!configOpen">{{configOpen?'−':'+'}} Event configuration</button><fieldset *ngIf="configOpen" [disabled]="!!draft.draftGrade || started || busy"><div class="fields">
<label>Roster source<select [ngModel]="draft.sourceTournamentId" (ngModelChange)="sourceChanged($event)" [disabled]="!!draft.id || busy"><option value="">Excel roster — no online registration needed</option><option *ngFor="let s of sources" [value]="s.id">{{s.name}}</option></select></label>
<label>Event name<input [(ngModel)]="draft.name" maxlength="200"></label><label>Event date<input type="date" [(ngModel)]="draft.date"></label>
<label>Players per team<input type="number" min="2" max="20" [(ngModel)]="draft.teamSize" [disabled]="roster.length>0 || busy"></label><label>SRR rounds<input type="number" min="1" max="30" [(ngModel)]="draft.srrRounds"></label><label>Knockout rounds<select [(ngModel)]="draft.knockoutRounds"><option *ngFor="let n of [1,2,3,4,5]" [ngValue]="n">{{n}} (top {{power(n)}})</option></select></label>
<label>Singles per encounter<input type="number" min="0" [(ngModel)]="draft.singles"></label><label>Doubles per encounter<input type="number" min="0" [(ngModel)]="draft.doubles"></label><label>Available boards<input type="number" min="1" [(ngModel)]="draft.boards"></label><label>Match duration (minutes)<input type="number" min="1" [(ngModel)]="draft.duration"></label><label>Rank restrictions<select [(ngModel)]="draft.rankingRule"><option value="FLEXIBLE">Flexible</option><option value="STRICT">Same rank</option><option *ngIf="draft.rankingRule==='CUSTOM'" disabled value="CUSTOM">Custom unavailable</option></select></label></div>
<div class="stats"><div><b>{{active}}</b>Participants</div><div><b>{{teams}}</b>Complete teams</div><div><b>{{reserves}}</b>Reserves</div><div><b>{{matches}}</b>SRR matches</div></div><p *ngIf="teams % 2">Odd team count: one bye per round.</p><p class="problem" *ngIf="teams>=2 && teams < power(draft.knockoutRounds)">Knockout size will automatically reduce to fit the available teams.</p><p *ngIf="!validLineup">Singles + twice Doubles must equal team size.</p></fieldset></div>
<div class="panel" *ngIf="!draft.draftGrade && !draft.teamsLocked && !started">
<h2>Excel draft setup</h2>
<a href="assets/CACA-Draft.xlsx" download>Download Excel template</a>
<p>Set the team size and choose your file. Select an online tournament above only if you want to compare registrations. Enter one row per player. G1 rows create teams. Leave other team names empty for live drafting.</p>
<label>Upload completed template (.xlsx, up to 1 MB)<input type="file" accept=".xlsx" (change)="readDraft($event)"></label>
<p class="problem" role="alert" *ngIf="sheetError">{{sheetError}}</p>
<div *ngIf="preview as plan">
<h3>Preview · {{plan.teams.length}} teams · {{plan.players.length}} players</h3>
<div *ngIf="plan.warnings.length">
<p class="problem" role="alert">{{plan.warnings.length}} registration warnings. Review before applying.</p>
<ul class="problem" style="max-height:15rem;overflow:auto"><li *ngFor="let warning of plan.warnings">{{warning}}</li></ul>
<p>Correct the workbook and upload it again, or continue with the Excel details. Unmatched or ambiguous players remain unlinked. Registrations will stay unchanged.</p>
</div>
<p *ngFor="let t of plan.teams">C{{t.captainRank}} · {{t.name}} — {{previewName(t,plan.players)}}</p>
<p *ngFor="let g of grades">G{{g}} · {{previewCount(g,plan.players)}} {{g===1?'captains assigned':'available for drafting'}}</p>
<details><summary>Review grades and ranks</summary>
<p *ngFor="let p of plan.players">G{{p.grade}} · Rank {{p.historicalRank}} · {{p.name}}</p></details>
<p>Applying replaces the active player pool and team assignments. Existing cancelled players stay cancelled. Save Team Event to keep changes.</p>
<button class="primary" [disabled]="busy" (click)="applySheet()">{{plan.warnings.length?'Ignore warnings and apply':'Apply to setup'}}</button>
<button (click)="preview=null">{{plan.warnings.length?'Discard and correct Excel':'Discard'}}</button>
</div></div>
<div class="panel"><h2>Participant pool <button (click)="playersOpen=!playersOpen">{{playersOpen?'Collapse':'Expand'}}</button></h2><fieldset *ngIf="playersOpen" [disabled]="!!draft.draftGrade || started || busy"><button *ngIf="draft.sourceTournamentId" (click)="fetchCandidates()" [disabled]="busy || !draft.sourceTournamentId">Load registrations</button> <button *ngIf="draft.sourceTournamentId" (click)="importAll()" [disabled]="busy || !candidates.length">Import all available</button>
<div *ngFor="let p of candidates" class="person"><span>{{p.name}}</span><button (click)="importOne(p)" [disabled]="has(p) || busy">{{has(p)?'Imported':'Import'}}</button></div>
<h3>Add walk-in</h3><div class="fields"><label>Name<input [(ngModel)]="walkName"></label><label>Phone<input [(ngModel)]="walkPhone" type="tel"></label></div><button (click)="addWalk()" [disabled]="!walkName.trim() || busy">Add player</button>
<h3>Player grading &amp; profiles</h3><p>Assign grades independently of historical ranking. Profiles are optional.</p><div class="stats"><div *ngFor="let g of grades"><b>{{gradeCount(g)}}</b>G{{g}}</div><div><b>{{gradeCount(null)}}</b>Unassigned</div></div><details *ngFor="let p of draft.participants" [hidden]="p.cancelled"><summary>{{p.name}} — {{p.grade ? 'G'+p.grade : 'Unassigned'}} {{p.historicalRank ? ' · Rank '+p.historicalRank : ''}}</summary><div class="fields"><label>Grade<select [(ngModel)]="p.grade"><option [ngValue]="null">Unassigned</option><option *ngFor="let g of grades" [ngValue]="g">G{{g}}</option></select></label><label>Historical rank<input type="number" min="1" [(ngModel)]="p.historicalRank"></label><label>Playing style<select [(ngModel)]="p.style"><option value="">Not specified</option><option>Offensive</option><option>Defensive</option><option>Balanced</option></select></label><label>Preferred format<select [(ngModel)]="p.preference"><option value="">Not specified</option><option>Singles</option><option>Doubles</option><option>Both</option></select></label><label>Player description<input maxlength="1000" [(ngModel)]="p.description"></label></div></details><h3>Selected participants ({{active}} active)</h3><div *ngFor="let p of draft.participants; let i=index" class="person"><span>{{i+1}}. {{p.name}} <small>{{p.cancelled?'Cancelled':p.registrationId?'Registered':'Event roster'}}</small></span><button (click)="toggleParticipant(p)" [disabled]="busy">{{p.cancelled?'Restore':'Cancel'}}</button></div></fieldset></div>
<div class="panel" *ngIf="draft.id || roster.length"><h2>{{draft.captainDraft ? "Captain Setup" : "Manage Teams"}} <button (click)="teamsOpen=!teamsOpen;clearRecovery()">{{teamsOpen?'Collapse':'Expand'}}</button></h2><fieldset *ngIf="teamsOpen" [disabled]="busy">
<label *ngIf="!draft.draftGrade && !started">Formation mode<select [ngModel]="draft.captainDraft ? 'draft' : 'manual'" (ngModelChange)="changeFormation($event)"><option value="manual">Manual — admin assigns players</option><option value="draft">Captain-led draft</option></select></label><p>{{roster.length}} teams · {{completeTeams}} complete · {{unassigned.length}} unassigned / reserve players</p>
<p>{{draft.captainDraft?'Captain-led draft · Captains choose one player per grade in turn.':'Manual · The admin assigns every player. No captain draft or lineup login is needed.'}}</p>
<button *ngIf="!started && !draft.teamsLocked" (click)="addTeam()">Add Team</button>
<p *ngIf="draft.teamsLocked || started">Team membership is locked. You can still change logos.</p>
<p role="status" *ngIf="teamNotice">{{teamNotice}}</p>
<p *ngIf="!draft.captainDraft && roster.length>teams" class="problem">Add {{roster.length*draft.teamSize-active}} more players in Participant pool to fill these teams.</p>
<p class="problem" role="alert" *ngIf="teamError">{{teamError}}</p>
<div *ngIf="extra as form" class="panel">
<h3>Add team · C{{roster.length+1}}</h3>
<p *ngIf="draft.draftGrade">Saving pauses the draft. Earlier grades go directly to the new team. Players in the current and later grades enter the draft pool. Have the new captain enter their roster phone before resuming.</p>
<p *ngIf="!draft.draftGrade">Enter the captain and any missing players. Other grades join the shared draft pool. Save Team Event after adding.</p>
<label>Team name<input [(ngModel)]="form.name" maxlength="100"></label>
<div class="fields" *ngFor="let row of form.players">
<label>{{row.grade===1?'Captain':'G'+row.grade+' player'}}<input [(ngModel)]="row.name" maxlength="200"></label>
<label>Ph# {{row.grade===1?'(required)':'(optional)'}}<input type="tel" maxlength="30" [(ngModel)]="row.phone"></label>
</div>
<div class="actions"><button (click)="confirmTeam()">{{draft.draftGrade?'Save team and pause draft':'Add to setup'}}</button>
<button (click)="extra=null;teamError=''">Cancel</button></div>
</div>
<div *ngIf="draft.captainDraft && draft.id && started" class="actions">
<button type="button" (click)="checkAccess()">Check SRR PINs</button>
<span *ngIf="accessCount">{{accessCount}}</span></div>
<div class="teamgrid"><article *ngFor="let t of roster; let ti=index" class="teamcard">
<ng-container *ngIf="draft.captainDraft; else manualTeam">
<header class="team-banner">
<img *ngIf="t.logo; else initials" [src]="t.logo" [alt]="t.name+' logo'">
<ng-template #initials><span class="initials">{{t.name.slice(0,2).toUpperCase()}}</span></ng-template>
<div><strong>{{t.name}}</strong>
<div>{{t.playerIds[0]?draftPlayer(t.playerIds[0]):'Select captain'}} · C{{t.captainRank || '–'}}</div>
<div>Ph# {{captainPhone(t) || 'Missing'}}</div></div>
</header>
<div class="actions">
<input hidden #badge type="file" accept="image/png,image/jpeg,image/webp" (change)="uploadLogo($event,t);badge.value=''">
<button type="button" (click)="badge.click()">{{t.logo?'Change logo':'Upload logo'}}</button>
<button *ngIf="t.logo" (click)="setLogo(t,'')">Remove logo</button>
<button type="button" *ngIf="!draft.draftGrade && !started && t.playerIds[0] && t.captainRank" (click)="editId=editId===t.id?'':t.id">{{editId===t.id?'Done':'Edit'}}</button>
</div>
<ng-container *ngIf="draft.id && t.playerIds[0]">
<div class="actions">
<button type="button" (click)="openRecovery(t)">{{recoveryId===t.id?'Close':started?'Phone & PIN':'Edit phone'}}</button>
<span>{{accessStatus[t.id] || ''}}</span>
</div>
<div class="recovery" *ngIf="recoveryId===t.id">
<label>Roster phone<input type="tel" [(ngModel)]="recoveryPhone"></label>
<button *ngIf="recoveryPhone!==captainPhone(t)" (click)="correctPhone(t)">Save phone correction</button>
<button *ngIf="started" (click)="resetPin(t)">Reset SRR PIN</button>
<p class="problem" *ngIf="recoveryError" role="alert">{{recoveryError}}</p>
</div></ng-container>
<div *ngIf="!draft.draftGrade && !started && (editId===t.id || !t.playerIds[0] || !t.captainRank)">
<label>Captain<select [ngModel]="t.playerIds[0]" (ngModelChange)="assign(t,0,$event)"><option value="">Select captain</option><option *ngFor="let p of available(t.playerIds[0],0)" [value]="p.id">{{p.name}} · {{p.phone}}</option></select></label>
<label>Team name<input [(ngModel)]="t.name" maxlength="100"></label>
<label>Captain rank<select [(ngModel)]="t.captainRank"><option [ngValue]="undefined">Select rank</option><option *ngFor="let rank of captainRanks" [ngValue]="rank">C{{rank}}</option></select></label>
<div class="actions">

<button (click)="removeTeam(t)">Remove team</button></div>
</div>
</ng-container>
<ng-template #manualTeam><header><img *ngIf="t.logo" [src]="t.logo" alt="Team logo"><span *ngIf="!t.logo" class="initials">{{t.name.slice(0,2).toUpperCase()}}</span><div><strong>{{t.name}}</strong></div></header>
<label *ngIf="!started">Team name<input [(ngModel)]="t.name" maxlength="100" [disabled]="busy"></label>
<label>Upload logo<input type="file" accept="image/png,image/jpeg,image/webp" (change)="uploadLogo($event,t)" [disabled]="busy"></label><button *ngIf="t.logo" (click)="setLogo(t,'')" [disabled]="busy">Remove logo</button>
<ng-container *ngIf="!started"><label *ngFor="let id of visibleSlots(t); let ri=index; trackBy:trackRank">{{ri===0?'Rank 1 — Captain':'Rank '+(ri+1)}}<select [ngModel]="id" (ngModelChange)="assign(t,ri,$event)" [disabled]="busy"><option value="">Select player</option><option *ngFor="let p of available(id,ri)" [value]="p.id">{{p.name}}{{p.grade ? " · G"+p.grade : ""}}{{p.historicalRank ? " · Rank "+p.historicalRank : ""}}</option></select></label>
<p>{{assignedCount(t)}} / {{draft.teamSize}} assigned</p><button (click)="removeTeam(t)" [disabled]="busy">Remove team</button></ng-container></ng-template></article></div>
<h3>Unassigned / reserve players</h3>
<ng-container *ngTemplateOutlet="groupEditor; context: {$implicit:'setup'}"></ng-container>
<p *ngIf="!unassigned.length">All active players assigned.</p><div class="pool-scroll" *ngIf="unassigned.length">
<table class="grade-pool" aria-label="Unassigned players by grade" *ngIf="gradeColumns as groups"><thead><tr>
<th scope="col" *ngFor="let group of groups">{{group.label}} ({{group.players.length}})</th></tr></thead>
<tbody><tr><td *ngFor="let group of groups"><div *ngFor="let p of group.players">{{p.name}}</div><span *ngIf="!group.players.length">—</span></td></tr></tbody></table></div>
<p *ngIf="draft.captainDraft && !draft.draftGrade">Click Save Team Event after edits. Confirm each captain has a unique roster phone. Captains can open the draft with that number.</p><p *ngIf="!ready && !draft.captainDraft">Complete all teams and resolve duplicate names before SRR readiness.</p><p *ngIf="ready && !draft.captainDraft">Team formation complete. Save before generating rounds.</p></fieldset></div>
<div class="panel live-draft" *ngIf="draft.id && draft.captainDraft">
<h2>Live Draft <button type="button" [attr.aria-expanded]="liveOpen" (click)="liveOpen=!liveOpen">{{liveOpen?'Collapse':'Expand'}}</button></h2>
<ng-container *ngIf="liveOpen">
<section class="group-edit" *ngIf="!started && !draft.teamsLocked">
<h3>Random assignment</h3>
<p>Fill empty spots only. Existing picks stay in place. Numbers show open spots.</p>
<p *ngIf="!draft.draftGrade">Assigning a later group first opens the draft with G2 paused.</p>
<div class="draft-actions">
<button *ngFor="let n of grades.slice(1)" [disabled]="busy || gradeDone(n) || roster.length<2 || availableGrade(n)<remainingGrade(n)" (click)="randomAssign(n)">{{gradeDone(n)?'G'+n+' complete':'Random G'+n+' ('+remainingGrade(n)+')'}}</button>
</div>
<ng-container *ngFor="let n of grades.slice(1)"><p class="problem" *ngIf="availableGrade(n)<remainingGrade(n)">G{{n}} needs {{remainingGrade(n)-availableGrade(n)}} more players.</p></ng-container>
<p role="status" *ngIf="randomNotice">{{randomNotice}}</p>
<div *ngIf="draft.draftGrade" style="margin-top:12px"><ng-container *ngTemplateOutlet="groupEditor; context: {$implicit:'live'}"></ng-container></div>
</section>
<p *ngIf="draftError" role="alert" class="draft-error">{{draftError}}</p>
<div *ngIf="!draft.draftGrade">
<p>Save the captain roster first. Captains join using their phone number. G2 starts with the highest captain number.</p>
<div class="draft-actions"><button class="draft-start" (click)="draftCommand(2,false)" [disabled]="busy">Start G2 in turns</button>
<button (click)="draftCommand(2,false,true)" [disabled]="busy">Open G2 to all captains</button></div>
<p>Open picks go to the first captain whose selection is saved. Each team gets one player per group.</p>
</div>
<ng-container *ngIf="draft.draftGrade as g">
<div *ngIf="!draft.teamsLocked" class="draft-desk">
<div class="draft-row">
<div><strong>G{{g}} · {{draft.draftPaused?'Paused':gradeDone(g)?'Complete':'In progress'}}</strong>
<div class="pick-count">{{pickedCount(g)}} of {{roster.length}} picks complete</div></div>
<div class="draft-actions">
<button *ngIf="!gradeDone(g)" (click)="draftCommand(g,draft.openDraft ? !!draft.draftPaused : false,!draft.openDraft)" [disabled]="busy">{{draft.openDraft?'Switch to turns':'Open G'+g+' to all captains'}}</button>
<button *ngIf="!gradeDone(g) || draft.draftPaused" (click)="draftCommand(g,!draft.draftPaused)" [disabled]="busy">{{draft.draftPaused?'Resume':'Pause'}} G{{g}}</button>
<button *ngIf="g<draft.teamSize" (click)="draftCommand(g+1,false)" [disabled]="!canAdvance(g)" aria-describedby="grade-hint">{{gradeDone(g+1)?'Review':'Start turns for'}} G{{g+1}}</button>
<button *ngIf="g<draft.teamSize && gradeDone(g) && !gradeDone(g+1)" [disabled]="!canAdvance(g)" (click)="draftCommand(g+1,false,true)">Open G{{g+1}} to all captains</button>
</div></div>
<div class="turn-focus" *ngIf="draft.openDraft && !gradeDone(g)" role="status"><strong>G{{g}} · {{draft.draftPaused?'Open draft paused':'Open to all captains'}}</strong>One pick per team. First saved pick wins.</div>
<div class="turn-focus" *ngIf="turnTeam as current" role="status">
<span>Current captain</span><strong>C{{current.captainRank}} · {{draftPlayer(current.playerIds[0])}}</strong><span>{{current.name}}</span>
</div>
<p class="draft-hint" id="grade-hint" *ngIf="g<draft.teamSize">{{advanceHint(g)}}</p>
<details *ngIf="!draft.openDraft && !gradeDone(g) && eligibleTurns(g).length">
<summary>Override current turn</summary>
<p>Give one pick to another waiting captain. Normal order resumes after that pick.</p>
<div class="draft-actions override-row">
<label>Captain for this pick
<select [ngModel]="chosenTurn(g)" (ngModelChange)="selectTurn(g,$event)" [disabled]="busy">
<option value="">Select a captain</option>
<option *ngFor="let t of eligibleTurns(g)" [value]="t.id">C{{t.captainRank}} · {{t.name}}</option>
</select></label>
<button [disabled]="busy || !chosenTurn(g)" (click)="setTurn(g)">Set turn</button>
</div></details>
</div>
<p *ngIf="draft.teamsLocked" class="notice">Teams locked. Generate SRR pairings under Tournament Execution.</p>
</ng-container>
<details [open]="!draft.draftGrade" class="grade-info">
<summary>Grade readiness</summary>
<div *ngFor="let grade of grades">G{{grade}} · {{availableGrade(grade)}} available · {{pickedCount(grade)}} assigned
<span class="problem" *ngIf="grade>1 && availableGrade(grade)<remainingGrade(grade)"> — Missing {{remainingGrade(grade)-availableGrade(grade)}}</span></div>
<p>Even grades start with the highest captain number. Odd grades go in reverse order.</p>
</details>
<ng-container *ngIf="draft.draftGrade as g">
<h3>G{{g}} selections</h3>
<article class="draft-team" *ngFor="let t of roster" [class.on-turn]="!draft.teamsLocked && turnTeam===t">
<div><strong>C{{t.captainRank}} · {{draftPlayer(t.playerIds[0])}}</strong> · {{t.name}}<small>Ph# {{captainPhone(t)}} · {{assignedCount(t)}} / {{draft.teamSize}} assigned</small></div>
<span>{{t.playerIds[g-1]?draftPlayer(t.playerIds[g-1]):draft.openDraft && !draft.draftPaused?'Can pick':turnTeam===t?'Current turn':'Waiting'}}</span></article>
<div class="draft-row finalize" *ngIf="g===draft.teamSize && !draft.teamsLocked">
<div><strong>Final roster review</strong><div>{{completeTeams}} of {{roster.length}} teams complete</div></div>
<button [disabled]="busy || draft.draftPaused || !gradeDone(g) || completeTeams!==teams || roster.length!==teams" (click)="manageDraft('LOCK')">Lock final teams</button>
</div>
<div class="draft-row history-title"><h3>Selection history</h3>
<button *ngIf="!draft.teamsLocked && draft.draftHistory?.length" [disabled]="busy" (click)="manageDraft('UNDO')">{{lastRandom?'Undo random assignment':'Undo last pick'}}</button></div>
<p *ngIf="!draft.draftHistory?.length">No picks yet.</p>
<p *ngFor="let h of recentPicks">{{h.time | date:'shortTime'}}{{h.randomBatch?' · Random':''}} · G{{h.grade}} · {{draftTeam(h.teamId)}} · {{draftPlayer(h.playerId)}}</p>
</ng-container>
</ng-container></div><button *ngIf="!draft.draftGrade && !started" class="primary" (click)="save()" [disabled]="busy || !validTeams || !validLineup || !draft.name.trim() || !draft.date || (!draft.sourceTournamentId && !draft.participants.length)">{{busy?'Please wait…':'Save Team Event'}}</button></div></section>`,styles:[`.draft-error,.problem,.notice.problem{color:#b42318;font-weight:400;background:transparent;padding:0} .tabs{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.setup{display:flex;flex-direction:column}.setup.reverse>.panel:nth-child(1){order:3}.setup.reverse>.panel:nth-child(2){order:2}.setup.reverse>.panel:nth-child(3){order:1}.setup.reverse>button{display:none}.execution{box-shadow:0 4px 18px #16354c12}.encounter{margin:10px 0}.encounter h4{display:flex;align-items:center;gap:8px}.encounter img,.pair img{width:30px;height:30px;object-fit:contain}.bracket{display:flex;gap:24px;overflow:auto}.column{min-width:210px;display:flex;flex-direction:column;justify-content:space-around;gap:12px}.pair{display:flex;flex-direction:column;gap:8px;text-align:left;background:#f0f7fb;position:relative}.pair span{display:flex;align-items:center;gap:5px}.winner{font-weight:bold;color:#187644}  fieldset{border:0;padding:0;margin:0;min-width:0} table{width:100%;border-collapse:collapse}td,th{padding:8px;border-bottom:1px solid #ddd;text-align:left}.teamgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:14px;margin-top:14px}.teamcard{border:1px solid #c7dbe7;border-radius:10px;padding:12px}.teamcard header{display:flex;align-items:center;gap:12px;background:#006b91;color:white;padding:12px;border-radius:8px}.teamcard img,.initials{width:56px;height:56px;object-fit:contain;background:white;color:#006b91;border-radius:8px}.initials{display:grid;place-items:center;font-weight:bold} .te{max-width:1100px;margin:auto;padding:12px;color:#16354c}.panel{border:1px solid #c7dbe7;border-radius:12px;padding:16px;margin:12px 0;background:#fff}.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}label{display:flex;flex-direction:column;gap:5px;margin:8px 0}input,select{width:100%;box-sizing:border-box;padding:9px;border:1px solid #a7bdce;border-radius:6px;color:#16354c;background:white}button{padding:8px 12px;border:1px solid #00749b;border-radius:6px;background:white;color:#005c80;cursor:pointer}button:disabled{opacity:.5;cursor:default}.primary{background:#006b91;color:white}.stats{display:flex;flex-wrap:wrap;gap:12px;margin-top:16px}.stats div{flex:1;min-width:100px;background:#edf6fa;padding:12px;border-radius:8px}.stats b{display:block;font-size:24px}.person{display:flex;justify-content:space-between;align-items:center;gap:8px;border-bottom:1px solid #e2e8ee;padding:8px 0}.person small{display:block;color:#52697b}.notice{padding:12px;background:#edf6fa;border-radius:8px}
.draft-desk{border:1px solid #cbdde7;border-radius:10px;padding:15px;margin:12px 0}
.execution>button.primary{display:block;margin:12px 0}
.execution .tabs{display:flex;flex-wrap:wrap;gap:12px;margin:12px 0}
.group-edit{margin:12px 0;padding:14px;background:#f4fafc;border:1px solid #c5dbe3;border-radius:8px}
.group-edit label{min-width:0}.group-edit select{max-width:100%}
.draft-row,.draft-team,.draft-actions,.turn-focus{display:flex;align-items:center;flex-wrap:wrap;gap:12px}
.draft-row,.draft-team{justify-content:space-between}
.draft-actions{gap:12px;max-width:100%}.draft-desk,.draft-actions,.draft-row>*{min-width:0}.turn-focus,.draft-hint{overflow-wrap:anywhere}.live-draft button{margin:0;min-height:38px;padding:9px 16px}
.te .live-draft button:disabled{background:#e9eff2;color:#576b78;border-color:#d4dfe5;opacity:1;cursor:not-allowed}
.turn-focus{margin-top:14px;background:#e6f4f8;border-left:4px solid #317e94;border-radius:5px;padding:11px 13px;color:#164b63;gap:6px 12px}
.turn-focus strong{font-size:1.06em}.draft-hint,.pick-count,.draft-team small{color:#496275;font-size:14px}
.pick-count,.draft-team small{display:block;margin-top:4px}.draft-hint{margin:10px 0 0}
.live-draft details{margin-top:14px}.live-draft summary{color:#275971;font-weight:600;cursor:pointer}
.override-row{align-items:flex-end}.override-row label{flex:1 1 210px;min-width:0;margin:0}.override-row select{min-height:38px}
.draft-team{padding:10px;border-bottom:1px solid #dae6ec;overflow-wrap:anywhere}
.draft-team.on-turn{background:#eff8fb;color:#164b63}.draft-team.on-turn>span{font-weight:600}
.history-title,.finalize{margin-top:18px;padding-top:14px;border-top:1px solid #c9dce5}
.history-title h3{margin:0}.grade-info{padding:12px;background:#f5f9fb;border-radius:8px}
@media(max-width:520px){.draft-actions{width:100%}.draft-actions button{flex:1 1 105px;min-height:44px}.override-row label{flex-basis:100%}.turn-focus{align-items:flex-start;flex-direction:column}.draft-desk{padding:10px}}
.recovery{background:#edf5f8;padding:12px;margin-top:10px;border-radius:8px}.recovery input[readonly]{font-family:monospace;font-size:15px;margin-bottom:8px}.teamcard header.team-banner{background:#175674;overflow-wrap:anywhere;line-height:1.55}
.team-banner strong{display:block;font-size:17px}.team-banner img,.team-banner .initials{flex:none}
.pool-scroll{overflow-x:auto}.grade-pool th{background:#285b71;color:white}
.grade-pool td,.grade-pool th{vertical-align:top;min-width:125px;border:1px solid #d1e1ea}
.grade-pool td{padding:0}.grade-pool td>*{display:block;padding:9px;overflow-wrap:anywhere}
.grade-pool td div:nth-child(even){background:#eef5f8}
.actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:12px}
.te button:not(.pair),.te button.primary{background:#285b71;color:white;border:1px solid #285b71;font-weight:500}
.te button:not(.pair):enabled:hover{background:#1f485b}
.te .tabs button:not(.primary){background:#edf4f7;color:#285b71;border-color:#bbcfd9}
.te .tabs button:not(.primary):enabled:hover{background:#dce9ef}
.te .draft-start{padding:11px 20px;font-size:15px}
.te input[hidden]{display:none}
.te button:focus-visible{outline:2px solid #275970;outline-offset:3px}
`]})
export class TeamEventComponent implements OnInit, OnDestroy {
 recoveryId='';recoveryPhone='';recoveryError='';accessCount='';

 accessStatus:Record<string,string>={};
 clearRecovery(){this.recoveryId=this.recoveryPhone=this.recoveryError='';}
 checkAccess(){
  const id=this.draft.id;if(!id)return;
  this.busy=true;
  this.http.get<Record<string,string>>(this.url+'/'+encodeURIComponent(id)+'/captains/access',this.options).pipe(captainRequestTimeout(15000)).subscribe({
   next:data=>{this.accessStatus=data;const rows=Object.values(data);
    this.accessCount=rows.filter(s=>s.startsWith('PIN set')).length+' of '+rows.length+' SRR PINs set';
    this.busy=false;this.cdr.detectChanges();},error:e=>this.fail(e)});
 }
 openRecovery(t:Team){
  const closing=this.recoveryId===t.id;this.clearRecovery();
  if(!closing){this.recoveryId=t.id;this.recoveryPhone=this.captainPhone(t);}
 }
 correctPhone(t:Team){
  const phone=this.recoveryPhone.trim();
  if(!/\d/.test(phone)){this.recoveryError='Enter the roster phone number.';return;}
  if(!confirm('Update the event phone for '+this.draftPlayer(t.playerIds[0])+'? This leaves online registration unchanged.'))return;
  this.recoveryError='';
  if(!this.draft.draftGrade&&!this.started&&!this.draft.teamsLocked){
   const person=this.draft.participants.find(p=>p.id===t.playerIds[0]);
   if(!person)return;
   const key=(v:string)=>(v||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
   if(this.roster.some(x=>x.id!==t.id&&key(this.captainPhone(x))===key(phone))){this.recoveryError='Another captain uses this phone.';return;}
   person.phone=phone;this.recoveryPhone=phone;this.recoveryError='Click Save Team Event to keep this phone.';return;
  }
  this.recoveryPhone=phone;
  this.teamUpdate('captains/'+encodeURIComponent(t.id)+'/phone',{version:this.draft.version,captainId:t.playerIds[0],phone},'Captain phone saved. Reopen the portal using the updated number.');
 }
 resetPin(t:Team){
  if(!this.draft.id||this.busy||!confirm('Verify '+this.draftPlayer(t.playerIds[0])+' is ready. Reset their SRR PIN and sign them out? Locked picks and lineups will remain.'))return;
  this.busy=true;
  this.http.post<void>(this.url+'/'+encodeURIComponent(this.draft.id)+'/captains/'+encodeURIComponent(t.id)+'/reset-pin',
    {captainId:t.playerIds[0],phone:this.captainPhone(t)},this.options).pipe(captainRequestTimeout(20000)).subscribe({
    next:()=>{this.busy=false;this.accessStatus[t.id]='PIN not set';this.accessCount='';this.clearRecovery();this.teamNotice='PIN reset. Ask the captain to reopen the portal and create a PIN for their active SRR pairing.';this.cdr.detectChanges();},
    error:e=>this.fail(e)});
 }
 get grades(){return Array.from({length:Math.max(0,Math.min(20,this.draft.teamSize||0))},(_,i)=>i+1);} gradeCount(g:number|null){return this.draft.participants.filter(p=>!p.cancelled&&(p.grade??null)===g).length;}
 playersOpen=true; teamsOpen=true; configOpen=true; selectedRound=0; selectedKO=false; view="SRR Rounds";
 sources:{id:string;name:string}[]=[]; events:EventSetup[]=[]; candidates:Participant[]=[]; draft=this.blank(); busy=false; message=''; walkName=''; walkPhone='';
 constructor(private http:HttpClient,private admin:AdminAccessService,private config:AppConfigService,private cdr:ChangeDetectorRef){}
 private get url(){return this.config.apiBaseUrl()+'/team-events';} private get options(){return {headers:new HttpHeaders({'X-Admin-Pin':this.admin.currentPin()})};}
 blank():EventSetup{return {sourceTournamentId:'',name:'',date:'2027-01-16',teamSize:5,srrRounds:5,knockoutRounds:3,singles:1,doubles:2,boards:12,duration:35,rankingRule:'FLEXIBLE',participants:[],teams:[]};}
 power(n:number){return 2**n;} ngOnInit(){this.load();this.draftTimer=setInterval(()=>this.pollDraft(),2000);} ngOnDestroy(){clearInterval(this.draftTimer);}
 manageDraft(action:string,captainRank?:number){this.randomNotice='';if(action!=='OVERRIDE'&&!confirm(action==='LOCK'?'Lock all final rosters?':this.lastRandom?'Undo the entire last random assignment and pause drafting?':'Undo the most recent selection and pause drafting?'))return;this.execute('draft-admin',{version:this.draft.version,action,captainRank});}
 draftError=""; availableGrade(g:number){return this.unassigned.filter(p=>p.grade===g).length;} remainingGrade(g:number){return Math.max(0,this.teams-this.roster.filter(t=>!!t.playerIds[g-1]).length);}
 private draftTimer:any; private draftPolling=false;
 private selectedTurn='';private turnContext='';
 pickedCount(g:number){return this.roster.filter(t=>!!t.playerIds[g-1]).length;}
 gradeDone(g:number){return this.roster.length>=2 && this.pickedCount(g)===this.roster.length;}
 get recentPicks(){return [...(this.draft.draftHistory||[])].reverse();}
 get turnTeam(){
  const g=this.draft.draftGrade;
  if(!g||this.draft.teamsLocked||this.draft.openDraft)return undefined;
  const waiting=this.roster.filter(t=>!t.playerIds[g-1]&&t.captainRank);
  return waiting.find(t=>t.captainRank===this.draft.overrideCaptain)||
    waiting.sort((a,b)=>g%2===0?b.captainRank!-a.captainRank!:a.captainRank!-b.captainRank!)[0];
 }
 eligibleTurns(g:number){
  const current=this.turnTeam;
  return this.roster.filter(t=>t!==current&&!t.playerIds[g-1]&&t.captainRank);
 }
 private turnKey(g:number){return [this.draft.id,this.draft.version,g].join('/');}
 selectTurn(g:number,id:string){this.selectedTurn=id;this.turnContext=this.turnKey(g);}
 chosenTurn(g:number){return this.turnContext===this.turnKey(g)&&this.eligibleTurns(g).some(t=>t.id===this.selectedTurn)?this.selectedTurn:'';}
 setTurn(g:number){
  const id=this.chosenTurn(g);
  const captain=this.roster.find(t=>t.id===id);
  if(!captain?.captainRank||this.busy||g!==this.draft.draftGrade||this.draft.teamsLocked)return;
  this.selectedTurn='';this.manageDraft('OVERRIDE',captain.captainRank);
 }
 canAdvance(g:number){
  return !this.busy&&!this.draft.draftPaused&&!this.draft.teamsLocked&&g===this.draft.draftGrade&&g<this.draft.teamSize&&
    this.gradeDone(g)&&this.roster.length===this.teams&&this.availableGrade(g+1)>=this.roster.length-this.pickedCount(g+1);
 }
 advanceHint(g:number){
  const left=this.roster.length-this.pickedCount(g);
  if(left)return left+' G'+g+(left===1?' pick remains':' picks remain')+' before G'+(g+1)+' can start.';
  if(this.draft.draftPaused)return 'Resume G'+g+' before advancing.';
  if(this.gradeDone(g+1))return 'G'+(g+1)+' is already filled. Open it to review the selections.';
  if(this.availableGrade(g+1)<this.roster.length-this.pickedCount(g+1))return 'G'+(g+1)+' needs '+(this.roster.length-this.pickedCount(g+1)-this.availableGrade(g+1))+' more players.';
  return 'Review the G'+g+' selections, then activate G'+(g+1)+'.';
 }

 editId='';
 captainPhone(t:Team){return this.draft.participants.find(p=>p.id===t.playerIds[0])?.phone||'';}
 draftPlayer(id:string){return this.draft.participants.find(p=>p.id===id)?.name??id;}
 draftTeam(id:string){return this.roster.find(t=>t.id===id)?.name??id;}
 private pollDraft(){if(!this.draft.id||!this.draft.draftGrade||this.busy||this.draftPolling)return;const id=this.draft.id;this.draftPolling=true;this.http.get<EventSetup>(this.url+'/'+encodeURIComponent(id)+'/draft',this.options).pipe(captainRequestTimeout(10000)).subscribe({next:e=>{this.draftPolling=false;if(this.draft.id===id&&!this.busy&&(e.version??0)>(this.draft.version??0)){this.draft=e;if(this.adminOrder && (e.lineupLocks?.includes(this.adminOrder.team)||this.adminOrder.round!==this.rounds.length))this.adminOrder=null;this.events=this.events.map(x=>x.id===e.id?structuredClone(e):x);this.cdr.detectChanges();}},error:()=>{this.draftPolling=false;}});}
 draftCommand(grade:number,paused:boolean,openDraft?:boolean){if(!this.draft.id||this.busy)return;
 if(this.draft.draftGrade && grade!==this.draft.draftGrade && !this.canAdvance(grade-1))return;
 if(!this.draft.draftGrade && grade===2){
  const saved=this.events.find(e=>e.id===this.draft.id);
  if(this.extra || !saved || JSON.stringify(saved.teams)!==JSON.stringify(this.roster) || JSON.stringify(saved.participants)!==JSON.stringify(this.draft.participants)){
   this.draftError='Finish or cancel Add Team and click Save Team Event before starting G2.';return;
  }
 }
 if(!openDraft&&!this.draft.draftGrade&&grade===2&&!confirm('Start G2? Captains can join with their roster phone at any time.'))return;
 this.draftError="";this.busy=true;this.http.post<EventSetup>(this.url+'/'+encodeURIComponent(this.draft.id)+'/draft',{grade,paused,openDraft,version:this.draft.version},this.options).pipe(captainRequestTimeout(20000)).subscribe({next:e=>{this.draft=e;this.events=this.events.map(x=>x.id===e.id?structuredClone(e):x);this.busy=false;this.message='Draft updated.';this.cdr.detectChanges();},error:e=>{this.draftError=e.error?.message || (e.name==='TimeoutError'?'Draft request timed out.':'Unable to update draft. Check connection and try again.');this.fail(e);}});}
 get active(){return this.draft.participants.filter(p=>!p.cancelled).length;} get teams(){return this.draft.teamSize>0?Math.floor(this.active/this.draft.teamSize):0;} get reserves(){return this.draft.teamSize>0?this.active%this.draft.teamSize:0;} get matches(){return Math.floor(this.teams/2)*(this.draft.singles+this.draft.doubles)*this.draft.srrRounds;} get validLineup(){return this.draft.teamSize>=2&&this.draft.singles>=0&&this.draft.doubles>=0&&this.draft.singles+2*this.draft.doubles===this.draft.teamSize;}
 get messageError(){return !!this.message&&!/saved successfully|eligible registrations found|reset authorized|draft updated|link copied|logo ready|draft prepared/i.test(this.message);}
 private fail(e:any){this.busy=false;this.message=e.status===403?'Access denied. Use an authorized tournament PIN.':e.status===409?'Event changed elsewhere. Refresh before editing.':(e.error?.message || 'Unable to save or load the event. Please retry.');this.cdr.detectChanges();}
 load(){this.busy=true;this.http.get<typeof this.sources>(this.url+'/sources',this.options).subscribe({next:s=>{this.sources=s;this.http.get<EventSetup[]>(this.url,this.options).subscribe({next:e=>{this.events=e;if(this.draft.id&&this.started){const current=e.find(x=>x.id===this.draft.id);if(current){this.draft=structuredClone(current);this.latest();}}this.busy=false;this.cdr.detectChanges();},error:e=>this.fail(e)});},error:e=>this.fail(e)});}
 preview:{warnings:string[];players:Participant[];teams:Team[];size:number;source:string}|null=null;
 sheetError='';
 previewCount(g:number,players:Participant[]){return players.filter(p=>p.grade===g).length;}
 previewName(t:Team,players:Participant[]){const p=players.find(x=>x.id===t.playerIds[0]);return p?p.name+' · Ph# '+p.phone:'';}
 private uploadNumber=0;
 readDraft(event:Event){
  const input=event.target as HTMLInputElement;
  const file=input.files?.[0];input.value='';
  if(!file)return;
  this.preview=null;this.sheetError='';
  const current=this.draft;
  const source=current.sourceTournamentId;
  if(file.size>1048576||!file.name.toLowerCase().endsWith('.xlsx')){this.sheetError='Select an .xlsx file up to 1 MB.';return;}
  const body=new FormData();body.append('file',file);
  this.busy=true;
  const upload=++this.uploadNumber;
  const path=this.draft.sourceTournamentId?'/sources/'+encodeURIComponent(this.draft.sourceTournamentId):'';
  this.http.post<DraftSheet>(this.url+path+'/draft-sheet',body,this.options)
   .pipe(captainRequestTimeout(30000)).subscribe({next:data=>{
    if(upload!==this.uploadNumber)return;
    this.busy=false;
    if(current!==this.draft||source!==this.draft.sourceTournamentId||this.started||this.draft.draftGrade){this.cdr.detectChanges();return;}
    try{this.preview=this.prepareSheet(data);}catch(err){this.sheetError=err instanceof Error?err.message:'Invalid roster';}
    this.cdr.detectChanges();
   },error:e=>{if(upload!==this.uploadNumber)return;this.busy=false;this.sheetError=e.error?.message||'Upload failed. Check the file and try again.';this.cdr.detectChanges();}});
 }
 prepareSheet(data:DraftSheet){
  const size=this.draft.teamSize,source=this.draft.sourceTournamentId;
  const key=(s:string)=>s.trim().replace(/\s+/g,' ').toLowerCase();
  const phone=(s:string)=> (s||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
  const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16)).join('-');
  const players:Participant[]=[],teams:Team[]=[],warnings:string[]=[];
  const seen=new Set<string>(),phones=new Set<string>(),names=new Set<string>();
  const pool=[...this.draft.participants,...data.registrations.filter(p=>!this.draft.participants.some(q=>q.id===p.id||q.registrationId===p.id))];
  const n=data.rows.filter(r=>/^G?1$/i.test(r.grade)).length;
  if(!Number.isInteger(size)||size<2||size>20)throw Error('Set the team size first.');
  if(n<2||n>200)throw Error('Enter 2–200 G1 captains.');
  const counts=Array(size+1).fill(0) as number[];
  const explicit=data.rows.some(r=>!!r.priority);
  for(const r of data.rows){
   const at='Row '+r.row+' — ';
   const g=Number(r.grade.replace(/^G/i,''));
   if(!r.name||!Number.isInteger(g)||g<1||g>size)throw Error(at+'enter a name and grade G1–G'+size+'.');
   const tel=phone(r.phone);
   if(r.phone&&(!/^[+() .0-9-]+$/.test(r.phone)||(g===1?!tel:tel.length<7||tel.length>15)))throw Error(at+'check the phone number.');
   const byName=pool.filter(p=>key(p.name)===key(r.name));
   const exact=tel?byName.filter(p=>phone(p.phone)===tel):byName;
   const matches=exact.length?exact:byName.filter(p=>!phone(p.phone));
   const found=matches.length===1?matches[0]:undefined;
   if(found?.cancelled)throw Error(at+'player is cancelled.');
   const label=at+r.name+' — ';
   if(source){
   if(matches.length>1)warnings.push(label+'multiple matches. Add a unique phone to link the correct player.');
   else if(!found&&byName.length)warnings.push(label+'phone differs from the saved number.');
   else if(!found&&tel&&pool.some(q=>phone(q.phone)===tel))warnings.push(label+'phone matches a different name.');
   else if(!found?.registrationId)warnings.push(label+'no matching registration.');
   else if(tel&&!phone(found.phone))warnings.push(label+'registration has no phone. Excel supplies it.');
   }
   const id=found?.id||uid(),identity=key(r.name)+'|'+(tel||phone(found?.phone||''));
   if(seen.has(id)||seen.has(identity)||players.some(q=>key(q.name)===key(r.name)&&(!phone(q.phone)||!tel&&!found?.phone)))throw Error(at+'duplicate player.');
   seen.add(id);seen.add(identity);
   const rank=r.rank?Number(r.rank):players.length+1;
   if(!Number.isInteger(rank)||rank<1||rank>2147483647)throw Error(at+'use a positive whole player rank.');
   const p:Participant={...found,id,registrationId:found?.registrationId??null,name:found?.name||r.name,phone:found?.phone||r.phone,cancelled:false,grade:g,historicalRank:rank};
   players.push(p);counts[g]++;
   if(g!==1){if(r.team||r.priority)throw Error(at+'only G1 captains receive teams and priority.');continue;}
   const priority=explicit?Number(r.priority.replace(/^C/i,'')):teams.length+1;
   if(!Number.isInteger(priority)||priority<1||priority>n||teams.some(t=>t.captainRank===priority))throw Error(at+'use unique priorities C1–C'+n+' or leave all priorities blank.');
   if(!r.team||r.team.length>100||names.has(key(r.team)))throw Error(at+'enter a unique team name of up to 100 characters.');
   names.add(key(r.team));
   const number=phone(p.phone);
   if(!number||phones.has(number))throw Error(at+'each captain needs a unique phone for login.');
   phones.add(number);
   const old=this.roster.find(t=>t.playerIds[0]===id);
   teams.push({id:old?.id||uid(),name:r.team,logo:this.roster.find(t=>key(t.name)===key(r.team))?.logo||'',captainRank:priority,playerIds:[id,...Array(size-1).fill('')]});
  }
  const gaps=counts.map((v,i)=>i&&v<n?'G'+i+' needs '+(n-v)+' more':'').filter(Boolean);
  if(gaps.length)throw Error(gaps.join(', ')+'. Each grade needs at least '+n+' players.');
  if(Math.floor(players.length/size)!==n)throw Error('For '+n+' teams list '+n*size+' players plus at most '+(size-1)+' reserves.');
  if(players.length+this.draft.participants.filter(p=>p.cancelled).length>1000)throw Error('Maximum 1,000 participants including cancellations.');
  teams.sort((a,b)=>a.captainRank!-b.captainRank!);
  return {players,teams,size,source,warnings};
 }
 applySheet(){this.closeGroups();this.extra=null;this.teamError=this.teamNotice='';
  const plan=this.preview;
  if(!plan||this.started||this.draft.draftGrade||this.draft.teamsLocked)return;
  if(plan.size!==this.draft.teamSize||plan.source!==this.draft.sourceTournamentId){this.sheetError='Setup changed. Upload the workbook again.';this.preview=null;return;}
  if(!confirm((plan.warnings.length?'Continue with '+plan.warnings.length+' registration warnings? ':'')+'Replace current assignments and active participants with this preview? Save Team Event will persist the changes.'))return;
  this.draft.participants=[...plan.players,...this.draft.participants.filter(p=>p.cancelled)];
  this.draft.teams=plan.teams;this.draft.captainDraft=true;
  this.preview=null;this.playersOpen=false;this.teamsOpen=true;this.candidates=[];
  this.message='Draft prepared. Save Team Event, then share the Captain Portal link before activating G2.';
 }
 newEvent(){this.adminOrder=null;this.liveOpen=true;this.randomNotice='';this.closeGroups();this.extra=null;this.teamError=this.teamNotice='';this.preview=null;this.sheetError='';this.editingRounds=false;this.clearRecovery();this.accessStatus={};this.accessCount='';this.draft=this.blank();this.configOpen=this.playersOpen=this.teamsOpen=true;this.selectedRound=0;this.selectedKO=false;this.candidates=[];this.message='';} open(id:string){this.adminOrder=null;this.liveOpen=true;this.randomNotice='';this.closeGroups();this.extra=null;this.teamError=this.teamNotice='';this.preview=null;this.sheetError='';this.editingRounds=false;this.clearRecovery();this.accessStatus={};this.accessCount='';const e=this.events.find(x=>x.id===id);if(e){this.draft=structuredClone(e);this.draft.teams??=[];this.candidates=[];this.message='';this.latest();}else this.newEvent();}
 sourceChanged(source:string){this.closeGroups();this.extra=null;this.teamError=this.teamNotice='';
  if(this.draft.id||this.busy)return;
  if((this.preview||this.draft.participants.length||this.roster.length)&&!confirm('Switch roster source and clear unsaved players, teams and preview?')){
   const previous=this.draft.sourceTournamentId;
   this.draft.sourceTournamentId=source;
   this.cdr.detectChanges();
   this.draft.sourceTournamentId=previous;
   return;
  }
  this.draft.sourceTournamentId=source;this.preview=null;this.sheetError='';this.candidates=[];this.draft.participants=[];this.draft.teams=[];
 }
 fetchCandidates(){this.busy=true;this.http.get<Participant[]>(this.url+'/sources/'+encodeURIComponent(this.draft.sourceTournamentId)+'/participants',this.options).subscribe({next:p=>{this.candidates=p;this.busy=false;this.message=`${p.length} eligible registrations found.`;this.cdr.detectChanges();},error:e=>this.fail(e)});}
 has(p:Participant){return this.draft.participants.some(x=>x.registrationId===p.registrationId);} importOne(p:Participant){if(!this.has(p))this.draft.participants.push({...p});} importAll(){this.candidates.forEach(p=>this.importOne(p));}
 addWalk(){if(this.walkName.trim()){this.draft.participants.push({id:Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16)).join('-'),registrationId:null,name:this.walkName.trim(),phone:this.walkPhone.trim(),cancelled:false});this.walkName='';this.walkPhone='';}}
 get roster():Team[]{return this.draft.teams??(this.draft.teams=[]);}
 assignedCount(t:Team){return t.playerIds.filter(Boolean).length;}
 trackRank(i:number){return i;}
 get assigned(){return new Set(this.roster.flatMap(t=>t.playerIds).filter(Boolean));}
 get unassigned(){const ids=this.assigned;return this.draft.participants.filter(p=>!p.cancelled&&!ids.has(p.id));}
 get gradeColumns(){
  const pool=this.unassigned;
  const columns=this.grades.map(g=>({label:'G'+g,players:pool.filter(p=>p.grade===g).sort((a,b)=>(a.historicalRank??Infinity)-(b.historicalRank??Infinity))}));
  const other=pool.filter(p=>!p.grade||!this.grades.includes(p.grade));
  if(other.length)columns.push({label:'Ungraded',players:other});
  return columns;
 }
 get captainRanks(){return Array.from({length:this.teams},(_,i)=>i+1);}
 visibleSlots(t:Team){return this.draft.captainDraft?t.playerIds.slice(0,1):t.playerIds;}
 changeFormation(mode:string){this.closeGroups();this.extra=null;this.teamError=this.teamNotice='';if(mode==='draft'&&this.roster.some(t=>t.playerIds.slice(1).some(Boolean))){if(!confirm('Clear existing non-captain assignments to prepare for drafting?'))return;for(const t of this.roster)t.playerIds=t.playerIds.map((id,i)=>i===0?id:'');}this.draft.captainDraft=mode==='draft';}
 available(id:string,position=0){return this.draft.participants.filter(p=>!p.cancelled&&(!this.draft.captainDraft||position!==0||p.grade===1)&&(p.id===id||!this.assigned.has(p.id)));}
 get completeTeams(){return this.roster.filter(t=>t.playerIds.length===this.draft.teamSize&&t.playerIds.every(Boolean)).length;}
 get validTeams(){if(this.extra||this.roster.length>this.teams)return false;const names=this.roster.map(t=>t.name.trim().toLowerCase());const ids=this.roster.flatMap(t=>t.playerIds).filter(Boolean);return (!this.draft.captainDraft || (this.roster.every(t=>!!t.captainRank&&this.captainRanks.includes(t.captainRank)&&this.draft.participants.some(p=>p.id===t.playerIds[0]&&p.grade===1&&!p.cancelled))&&new Set(this.roster.map(t=>t.captainRank)).size===this.roster.length))&&names.every(Boolean)&&new Set(names).size===names.length&&new Set(ids).size===ids.length&&ids.every(id=>this.draft.participants.some(p=>p.id===id&&!p.cancelled))&&this.roster.every(t=>t.playerIds.length===this.draft.teamSize);}
 get ready(){return (!this.draft.captainDraft||!!this.draft.teamsLocked)&&this.validTeams&&this.roster.length===this.teams&&this.completeTeams===this.teams&&this.teams>=2;}
 teamError='';
 extra:{name:string;grade:number;players:{grade:number;name:string;phone:string}[]}|null=null;
 addTeam(){
  if(this.started||this.draft.teamsLocked||this.busy)return;
  this.teamError='';
  if(this.roster.length>=200){this.teamError='The team limit is 200.';return;}
  if(this.draft.captainDraft&&(this.roster.length>=this.teams||this.draft.draftGrade)){
   if(this.extra)return;
   const grade=this.draft.draftGrade||0;
   const needed=this.grades.filter(g=>g===1||g<grade||this.gradeCount(g)<this.roster.length+1);
   this.extra={name:'',grade,players:needed.map(g=>({grade:g,name:'',phone:''}))};
   return;
  }
  let n=this.roster.length+1;while(this.roster.some(t=>t.name.toLowerCase()===('team '+n)))n++;this.roster.push({id:Array.from(crypto.getRandomValues(new Uint32Array(4)),v=>v.toString(16)).join('-'),name:'Team '+n,logo:'',playerIds:Array(this.draft.teamSize).fill('')});}
 confirmTeam(){
  const form=this.extra;
  if(!form||this.busy||this.started||this.draft.teamsLocked)return;
  this.teamError='';
  if(form.grade!==(this.draft.draftGrade||0)){this.extra=null;this.teamError='Grade changed. Reopen Add Team.';return;}
  const name=form.name.trim();
  if(!name||this.roster.some(t=>t.name.trim().toLowerCase()===name.toLowerCase())){this.teamError='Enter a unique team name.';return;}
  const digits=(v:string)=>(v||'').replace(/\D/g,'').replace(/^1(?=\d{10}$)/,'');
  const uid=()=>Array.from(crypto.getRandomValues(new Uint32Array(4)),n=>n.toString(16)).join('-');
  const players:Participant[]=[];
  for(const row of form.players){
   const phone=row.phone.trim(),tel=digits(phone),person=row.name.trim();
   if(!person||(row.grade===1?!tel:!!phone&&(tel.length<7||tel.length>15))){this.teamError='Check the name and phone for G'+row.grade+'.';return;}
   if([...this.draft.participants,...players].some(p=>!p.cancelled&&((!!tel&&digits(p.phone)===tel)||(person.toLowerCase()===p.name.trim().toLowerCase()&&(!tel||!digits(p.phone)))))){
    this.teamError='Duplicate player or phone in G'+row.grade+'.';return;
   }
   players.push({id:uid(),registrationId:null,name:person,phone,cancelled:false,grade:row.grade});
  }
  if(Math.floor((this.active+players.length)/this.draft.teamSize)!==this.roster.length+1){
   this.teamError='Review the reserve count and grade assignments before adding this team.';return;
  }
  if(form.grade){
   if(!confirm('Save '+name+' and pause drafting? Players in completed grades will be assigned to this team.'))return;
   this.teamUpdate('extra-team',{version:this.draft.version,name,players:form.players},'Team added. Have the new captain join by phone, then click Resume.');
   return;
  }
  const ids=Array(this.draft.teamSize).fill('');
  ids[0]=players[0].id;
  this.draft.participants.push(...players);
  this.roster.push({id:uid(),name,logo:'',playerIds:ids,captainRank:this.captainRanks.find(rank=>!this.roster.some(t=>t.captainRank===rank))});
  this.extra=null;this.teamNotice='Team added to setup. Click Save Team Event to keep it.';
 }
 editorPlace='';
 moveId='';destination=0;exchange='';groupNotice='';
 randomNotice='';
 get lastRandom(){return !!this.recentPicks[0]?.randomBatch;}
 randomAssign(g:number){
  if(!this.draft.id||this.busy||this.started||this.draft.teamsLocked||this.gradeDone(g))return;
  const saved=this.events.find(e=>e.id===this.draft.id);
  this.randomNotice=this.draftError='';
  if(this.extra||!saved||(!this.draft.draftGrade&&(JSON.stringify(saved.teams)!==JSON.stringify(this.roster)||JSON.stringify(saved.participants)!==JSON.stringify(this.draft.participants)))){
   this.draftError='Finish setup and save the team event before assigning players.';return;
  }
  this.teamUpdate('random-grade',{version:this.draft.version,grade:g},'G'+g+' filled. Review the assignments in Selection history.');
 }
 get movable(){return this.unassigned.filter(p=>p.grade && p.grade>=2 && p.grade<=this.draft.teamSize);}
 get moving(){return this.movable.find(p=>p.id===this.moveId);}
 get destinations(){const p=this.moving;return this.grades.filter(g=>p && g>1 && g!==p.grade);}
 get partners(){return this.movable.filter(p=>p.grade===this.destination);}
 get shortGroup(){const g=this.moving?.grade;return !!g && !this.exchange && this.gradeCount(g)<=this.roster.length;}
 get validMove(){return !this.busy && !this.started && !this.draft.teamsLocked &&
  this.destinations.includes(this.destination) && (this.exchange?this.partners.some(p=>p.id===this.exchange):!this.draft.draftGrade || !this.shortGroup);}
 closeGroups(){this.editorPlace='';this.moveId=this.exchange=this.groupNotice='';this.destination=0;}
 applyGroup(){
  const p=this.moving,q=this.partners.find(x=>x.id===this.exchange);
  if(!p || !this.validMove)return;
  const note=p.name+' moved to G'+this.destination+(q?' and '+q.name+' moved to G'+p.grade:'')+'.';
  if(this.draft.draftGrade){
   this.teamUpdate('player-groups',{version:this.draft.version,playerId:p.id,target:this.destination,swapId:this.exchange},note);
   return;
  }
  if(q)q.grade=p.grade;
  p.grade=this.destination;
  this.closeGroups();this.teamError=this.teamNotice='';
  this.groupNotice=note+' Click Save Team Event to save changes.';
 }
 teamNotice='';
 private teamUpdate(path:string,body:unknown,text:string){
  this.busy=true;this.teamError=this.teamNotice='';
  this.http.post<EventSetup>(this.url+'/'+encodeURIComponent(this.draft.id!)+'/'+path,body,this.options).pipe(captainRequestTimeout(20000)).subscribe({
   next:e=>{
    this.draft=e;this.events=this.events.map(x=>x.id===e.id?structuredClone(e):x);
    if(path==='random-grade'){this.closeGroups();this.randomNotice=text;}
    if(path==='player-groups'){this.closeGroups();this.groupNotice=text;}
    if(path==='extra-team')this.extra=null;
    this.teamNotice=path==='random-grade'?'':text;this.busy=false;this.cdr.detectChanges();
   },error:e=>{this.busy=false;this.teamError=e.status===409?'Event changed. Check the latest roster and retry.':e.error?.message||'Unable to confirm save. Refresh and check the roster.';if(path==='random-grade')this.draftError=this.teamError;this.cdr.detectChanges();}
  });
 }
 setLogo(t:Team,logo:string){
  if(this.started||this.draft.draftGrade||this.draft.teamsLocked){
   this.teamUpdate('teams/'+encodeURIComponent(t.id)+'/logo',{version:this.draft.version,logo},'Team logo saved.');
  }else{
   t.logo=logo;this.teamNotice='Logo updated. Click Save Team Event to keep it.';this.teamError='';
  }
 }
 assign(t:Team,i:number,id:string){if(!id||this.available(t.playerIds[i],i).some(p=>p.id===id))t.playerIds[i]=id;}
 removeTeam(t:Team){if(confirm('Remove '+t.name+' and release its players?'))this.draft.teams=this.roster.filter(x=>x.id!==t.id);}
 toggleParticipant(p:Participant){if(!p.cancelled&&this.assigned.has(p.id)){if(!confirm('Cancel this player and clear their team assignment?'))return;for(const t of this.roster)t.playerIds=t.playerIds.map(id=>id===p.id?'':id);}p.cancelled=!p.cancelled;}
 uploadLogo(event:Event,t:Team){const input=event.target as HTMLInputElement;const file=input.files?.[0];if(!file)return;if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>5000000){this.teamError='Choose a PNG, JPEG or WebP image under 5 MB.';return;}this.busy=true;const reader=new FileReader();const finish=(msg:string)=>{this.busy=false;this.teamError=msg;this.cdr.detectChanges();};reader.onerror=()=>finish('Logo could not be read.');reader.onload=()=>{const img=new Image();img.onerror=()=>finish('Invalid logo image.');img.onload=()=>{try{const canvas=document.createElement('canvas');canvas.width=256;canvas.height=256;const ctx=canvas.getContext('2d');if(!ctx)throw Error();const scale=Math.min(256/img.width,256/img.height);const w=img.width*scale,h=img.height*scale;ctx.drawImage(img,(256-w)/2,(256-h)/2,w,h);const logo=canvas.toDataURL('image/webp',0.8);if(logo.length>100000)throw Error();this.busy=false;this.setLogo(t,logo);this.cdr.detectChanges();}catch{finish('Logo could not be resized.');}};img.src=String(reader.result);};reader.readAsDataURL(file);}
 get rounds(){return this.draft.rounds??[];}
 get started(){return this.rounds.length>0;}
 get roundComplete(){return this.rounds.every(r=>r.encounters.every(x=>(!x.b||x.matches.length>0)&&x.matches.every(m=>m.scoreA!=null&&m.scoreB!=null)));}
 liveOpen=true;
 adminOrder:{event:string;round:number;team:string;ids:string[];order:number[];error:string}|null=null;
 beginLineup(team:string,round:number){
  const t=this.roster.find(x=>x.id===team);
  if(!t||!this.draft.id||this.busy||this.draft.lineupLocks?.includes(team))return;
  if(this.adminOrder?.team===team && this.adminOrder.round===round && this.adminOrder.event===this.draft.id)return;
  if(this.adminOrder && this.adminOrder.round===round && this.adminOrder.order.some((p,i)=>p!==i) &&
    !confirm('Discard the unsaved lineup for '+this.teamName(this.adminOrder.team)+'?'))return;
  this.adminOrder={event:this.draft.id,team,round,ids:[...t.playerIds],order:t.playerIds.map((_,i)=>i),error:''};
 }
 adminSlot(i:number){
  const n=i-this.draft.singles;
  return n<0?'Singles '+(i+1):'Doubles '+(Math.floor(n/2)+1)+' · Player '+(n%2+1);
 }
 swapAdmin(i:number,pos:number){
  const order=this.adminOrder?.order;
  if(!order||this.busy||this.draft.rankingRule==='STRICT')return;
  const j=order.indexOf(pos);
  if(j>=0)[order[i],order[j]]=[order[j],order[i]];
 }
 shuffleAdmin(){
  const order=this.adminOrder?.order;
  if(!order||this.busy||this.draft.rankingRule==='STRICT')return;
  const before=order.slice();
  for(let i=order.length-1;i>0;i--){
   const j=Math.floor(Math.random()*(i+1));
   [order[i],order[j]]=[order[j],order[i]];
  }
  if(order.length>1 && order.every((p,i)=>p===before[i]))order.push(order.shift()!);
 }
 lockAdmin(){
  const edit=this.adminOrder;
  if(!edit||this.busy||this.draft.id!==edit.event||this.rounds.length!==edit.round||this.draft.lineupLocks?.includes(edit.team))return;
  if(!confirm('Lock '+this.teamName(edit.team)+' for SRR '+edit.round+'? This lineup cannot be changed after locking.'))return;
  this.busy=true;edit.error='';
  this.http.post<EventSetup>(this.url+'/'+encodeURIComponent(edit.event)+'/admin-lineup/'+encodeURIComponent(edit.team),
   {round:edit.round,order:edit.order},this.options).pipe(captainRequestTimeout(20000)).subscribe({
   next:e=>{
    this.busy=false;
    this.events=this.events.map(x=>x.id===e.id?structuredClone(e):x);
    if(this.draft.id===edit.event){this.draft=e;this.adminOrder=null;this.message='Saved successfully. '+this.teamName(edit.team)+' lineup locked for SRR '+edit.round+'.';}
    this.cdr.detectChanges();
   },error:e=>{
    this.busy=false;edit.error=e.status===409?'Another update was saved. Check the lineup status and retry if pending.':e.error?.message||'Check the lineup status before retrying.';
    this.pollDraft();this.cdr.detectChanges();
   }
  });
 }
 teamName(id:string){return this.roster.find(t=>t.id===id)?.name??id;}
 playerNames(ids:string[]){return ids.map(id=>this.draft.participants.find(p=>p.id===id)?.name??id).join(' & ');}
 get standings(){const rows=this.roster.map(t=>({id:t.id,name:t.name,w:0,m:0,pd:0}));for(const r of this.rounds)for(const x of r.encounters){const a=rows.find(t=>t.id===x.a);const b=rows.find(t=>t.id===x.b);if(!a)continue;if(!b){a.w++;continue;}if(x.matches.some(m=>m.scoreA==null||m.scoreB==null))continue;let wa=0,wb=0,pd=0;for(const m of x.matches){const d=m.scoreA!-m.scoreB!;if(d>0)wa++;if(d<0)wb++;pd+=d;}a.w+=Number(wa>wb);b.w+=Number(wb>wa);a.m+=wa;b.m+=wb;a.pd+=pd;b.pd-=pd;}return rows.sort((a,b)=>b.w-a.w||b.m-a.m||b.pd-a.pd||a.id.localeCompare(b.id));}
 editingRounds=false;
 newSrr=1;
 newKo=1;
 roundPolicy='STRICT';
 newRanking='FLEXIBLE';
 get minimumSrr(){return Math.max(1,this.rounds.length);}
 maxSrr(policy:string){
  const count=this.roster.length;
  return policy==='STRICT'?Math.min(30,count-1+count%2):30;
 }
 get maxKo(){return Math.min(5,Math.floor(Math.log2(Math.max(2,this.roster.length))));}
 get invalidSrr(){return this.draft.srrRounds>this.maxSrr(this.draft.pairingMode||'STRICT');}
 rangeText(policy:string){
  const limit=this.maxSrr(policy);
  const range=(low:number,high:number)=>low===high?String(low):low+'–'+high;
  if(limit<this.minimumSrr)return 'Already generated '+this.rounds.length+' rounds. Choose Flexible or Repeat allowed. Allowed knockout rounds: '+range(1,this.maxKo)+'.';
  return 'Allowed SRR rounds: '+range(this.minimumSrr,limit)+'. Allowed knockout rounds: '+range(1,this.maxKo)+' (up to '+this.power(this.maxKo)+' teams).';
 }
 get roundWarning(){
  const issues=[];
  if(this.invalidSrr)issues.push('Too many SRR rounds for strict pairings. Reduce rounds or allow repeats.');
  if(this.draft.knockoutRounds>this.maxKo)issues.push('Knockout rounds will automatically reduce to '+this.maxKo+'.');
  if(this.draft.rankingRule==='CUSTOM')issues.push('Custom lineups are unavailable. Choose Flexible or Same rank in Edit rounds.');
  return issues.length?issues.join(' ')+' '+this.rangeText(this.draft.pairingMode||'STRICT'):'';
 }
 get srrOptions(){return Array.from({length:Math.max(0,this.maxSrr(this.roundPolicy)-this.minimumSrr+1)},(_,i)=>i+this.minimumSrr);}
 get koOptions(){return Array.from({length:this.maxKo},(_,i)=>i+1);}
 get validRoundEdit(){return this.srrOptions.includes(this.newSrr)&&this.koOptions.includes(this.newKo);}
 changePolicy(policy:string){
  this.roundPolicy=policy;
  this.newSrr=Math.max(this.minimumSrr,Math.min(this.newSrr,this.maxSrr(policy)));
 }
 editRounds(){
  this.message='';
  this.roundPolicy=this.draft.pairingMode||'STRICT';
  this.newRanking=this.draft.rankingRule==='STRICT'?'STRICT':'FLEXIBLE';
  this.newSrr=Math.max(this.minimumSrr,Math.min(this.draft.srrRounds,this.maxSrr(this.roundPolicy)));
  this.newKo=Math.min(this.draft.knockoutRounds,this.maxKo);
  this.editingRounds=true;
 }
 saveRounds(){
  if(this.validRoundEdit)this.execute('round-settings',{version:this.draft.version,srr:this.newSrr,knockout:this.newKo,policy:this.roundPolicy,ranking:this.newRanking});
 }
 get effectiveKO(){return Math.min(this.draft.knockoutRounds,Math.floor(Math.log2(Math.max(2,this.roster.length))));}
 get kos(){return this.draft.knockouts??[];}
 stage(n:number){const left=this.effectiveKO-n;return left===0?'Finals':left===1?'Semifinals':left===2?'Quarterfinals':'Round of '+2**(left+1);}
 latest(){this.selectedKO=this.kos.length>0;this.selectedRound=this.selectedKO?this.kos.length:this.rounds.length;if(this.started)this.configOpen=this.playersOpen=this.teamsOpen=false;}
 choose(n:number,ko:boolean){this.selectedRound=n;this.selectedKO=ko;}
 get selectedRounds(){return (this.selectedKO?this.kos:this.rounds).filter(r=>r.number===this.selectedRound);}
 editable(r:Round){return this.selectedKO?r.number===this.kos.length:!this.kos.length&&r.number===this.rounds.length;}
 logo(id:string){return this.roster.find(t=>t.id===id)?.logo;}
 seed(id:string|null){return id?(this.draft.seeds??[]).indexOf(id)+1:0;}
 wins(x:Round['encounters'][number],a:boolean){return x.matches.filter(m=>m.scoreA!=null&&m.scoreB!=null&&(a?m.scoreA>m.scoreB:m.scoreB>m.scoreA)).length;}
 winner(x:Round['encounters'][number]){if(!x.b||x.matches.some(m=>m.scoreA==null||m.scoreB==null))return null;const w=this.wins(x,true)-this.wins(x,false);const pd=x.matches.reduce((sum,m)=>sum+m.scoreA!-m.scoreB!,0);return (w||pd)>0?x.a:(w||pd)<0?x.b:null;}
 get koReady(){return !this.kos.length||this.kos[this.kos.length-1].encounters.every(x=>!!this.winner(x));}
 get champion(){return this.kos.length===this.effectiveKO?this.winner(this.kos[this.kos.length-1].encounters[0]):null;}
 generateKO(){if(confirm('Generate '+this.stage(this.kos.length+1)+'?'))this.execute('knockouts',this.draft.version);}
 generate(){if(!confirm(this.draft.captainDraft?'Generate SRR pairings and open private lineup selection?':'Generate next round from saved team formation?'))return;this.execute('rounds',this.draft.version);}
 score(encounter:number,match:number,a:string,b:string){if(a.trim()===''||b.trim()===''||!Number.isInteger(Number(a))||!Number.isInteger(Number(b))){this.message='Enter both integer scores.';return;}this.execute('scores',{version:this.draft.version,round:this.selectedRound,knockout:this.selectedKO,encounter,match,a:Number(a),b:Number(b)});}
 mobileLink(token:string){return location.origin+'/team-event/score/'+encodeURIComponent(this.draft.id!)+'/'+encodeURIComponent(token);}
 copyLink(token:string){navigator.clipboard?.writeText(this.mobileLink(token)).then(()=>{this.message='Link copied.';this.cdr.detectChanges();}).catch(()=>{this.message='Select and copy the link manually.';this.cdr.detectChanges();});}
 makeLink(encounter:number,match:number){this.execute('mobile-link',{version:this.draft.version,round:this.selectedRound,knockout:this.selectedKO,encounter,match});}
 execute(path:string,body:any){this.busy=true;this.http.post<EventSetup>(this.url+'/'+encodeURIComponent(this.draft.id!)+'/'+path,body,this.options).subscribe({next:e=>{this.draft=e;this.events=[...this.events.filter(x=>x.id!==e.id),structuredClone(e)];this.busy=false;this.message='Saved successfully.';if(path==='round-settings')this.editingRounds=false;if(path==='rounds')this.view='SRR Rounds';if(path!=='scores'&&path!=='mobile-link')this.latest();this.cdr.detectChanges();},error:e=>this.fail(e)});}
 save(){this.closeGroups();this.busy=true;const request=this.draft.id?this.http.put<EventSetup>(this.url+'/'+encodeURIComponent(this.draft.id),this.draft,this.options):this.http.post<EventSetup>(this.url,this.draft,this.options);request.subscribe({next:e=>{this.draft=e;this.events=[...this.events.filter(x=>x.id!==e.id),structuredClone(e)];this.busy=false;this.teamNotice=this.teamError='';this.clearRecovery();this.accessStatus={};this.accessCount='';this.message='Team Event saved successfully.';this.configOpen=false;this.playersOpen=false;this.teamsOpen=false;this.cdr.detectChanges();},error:e=>this.fail(e)});}
}
