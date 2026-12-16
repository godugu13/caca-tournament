import { Component, OnInit, ChangeDetectorRef, ChangeDetectionStrategy, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { timeout, Subscription } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { AppConfigService } from '../../services/app-config.service';
interface Player {id:string;name:string;grade:number|null;historicalRank:number|null;style:string;preference:string;description:string;team:string|null;}
interface Lineup {round:number;opponent:string|null;singles:number;strict:boolean;own:number[]|null;
 fixtures:{type:string;own:string;other:string;venue:number;wave:number}[];}
interface View {pinState:string;pinRound:number;lineup?:Lineup|null;teamsLocked?:boolean;rosterNames:string[];token:string;draftGrade:number|null;draftPaused:boolean;openDraft?:boolean;activeCaptain:number|null;eventName:string;teamName:string;logo:string;captainRank:number;teamSize:number;players:Player[];}
@Component({changeDetection:ChangeDetectionStrategy.Default,standalone:true,imports:[CommonModule,FormsModule],template:`
<section><h1>Captain Portal</h1><p role="status" [class.problem]="message!=='Selection locked.'">{{message}}</p>
<form *ngIf="!view" (ngSubmit)="login()">
<label>Team Event<select name="event" [(ngModel)]="id" required [disabled]="busy"><option value="">Select event</option><option *ngFor="let e of events" [value]="e.id">{{e.name}}</option></select></label>
<label>Captain phone<input name="phone" type="tel" autocomplete="tel" [(ngModel)]="phone" required [disabled]="busy"></label>
<small>Use the number on your captain card.</small>
<button type="submit" class="signin" [disabled]="busy || !id || !phone">{{busy?'Opening…':'Continue'}}</button>
</form>
<ng-container *ngIf="view as v"><header><div class="identity"><img *ngIf="v.logo" [src]="v.logo" alt="Team logo"><h2>{{v.teamName}}</h2><p>{{v.eventName}} · C{{v.captainRank}}</p></div><div class="live-roster"><h3>My Team Roster</h3><div class="roster-row" *ngFor="let g of grades"><b>{{g===1?'C'+v.captainRank:'G'+g}}</b><span [class.pending]="!v.rosterNames[g-1]" [class.captain-name]="g===1">{{v.rosterNames[g-1] || "Awaiting selection"}}<small *ngIf="g===1">Captain</small></span></div></div></header><button [disabled]="busy" (click)="logout()">Captain Logout</button><ng-container *ngIf="v.teamsLocked">
<p class="locked" role="status">Teams Locked</p>
<form *ngIf="v.pinState" (ngSubmit)="unlock(v)">
<h3>SRR Round {{v.pinRound}} · {{v.pinState==='CREATE'?'Create your PIN':'Unlock lineup'}}</h3>
<p>{{v.pinState==='CREATE'?'Choose four digits once for this event. Reuse them each round.':'Enter your four-digit PIN to view and arrange your players.'}}</p>
<label>SRR PIN<input type="password" name="pin" inputmode="numeric" maxlength="4" autocomplete="off" [(ngModel)]="pin" required></label>
<label *ngIf="v.pinState==='CREATE'">Confirm PIN<input type="password" name="pinConfirm" inputmode="numeric" maxlength="4" autocomplete="off" [(ngModel)]="pinConfirm" required></label>
<p class="problem" role="alert" *ngIf="pinError">{{pinError}}</p>
<button [disabled]="busy" type="submit">{{v.pinState==='CREATE'?'Set PIN and open lineup':'Unlock lineup'}}</button>
<small>Forgot your PIN? Ask your admin to reset it on your captain card.</small>
</form>
<p *ngIf="!v.lineup && !v.pinState">No active SRR pairing.</p>
<article *ngIf="v.lineup as l">
<h3>SRR Round {{l.round}} · {{l.opponent?'vs '+l.opponent:'BYE'}}</h3>
<ng-container *ngIf="l.opponent">
<div *ngIf="!l.fixtures.length">
<p>{{l.own?'Lineup locked. Waiting for the other captain.':l.strict?'Same rank order is required. Review and lock.':'Select a player to swap positions. Your order stays private until both captains lock.'}}</p>
<label *ngFor="let g of grades; let i=index">{{slotLabel(i,l.singles)}}
<select [ngModel]="order[i]" (ngModelChange)="swap(i,$event)" [disabled]="busy || l.strict || !!l.own">
<option *ngFor="let name of v.rosterNames;let j=index" [ngValue]="j">G{{j+1}} · {{name}}</option>
</select></label>
<button class="active" *ngIf="!l.own" (click)="submit(l)" [disabled]="busy">Lock lineup</button>
<p role="alert" *ngIf="lineupError">{{lineupError}}</p>
</div>
<div class="fixture" *ngFor="let m of l.fixtures"><strong>{{m.type}} · Venue #{{m.venue}} · Wave {{m.wave}}</strong><p>{{m.own}} vs {{m.other}}</p></div>
</ng-container></article></ng-container>
<ng-container *ngIf="!v.teamsLocked"><h3>Live draft</h3><p role="status">{{rosterComplete(v.rosterNames)?'Draft completed — Waiting for Admin to lock teams':v.draftPaused?'Draft paused':v.openDraft?(canPick(v)?'Open to all captains · Pick now':'Your pick is saved. Waiting for the next group.'):v.activeCaptain===v.captainRank?'IT IS YOUR TURN!':v.activeCaptain?'Waiting for C'+v.activeCaptain:'Waiting for Admin to activate a grade'}} · {{v.draftGrade?'G'+v.draftGrade:''}}</p><button (click)="sound=!sound">{{sound?'Mute turn sound':'Enable turn sound'}}</button><h3>Player pool</h3><p>{{v.openDraft?'First saved selection wins. One player per team in this group.':'Browse all grades. Only the active captain can lock an available player.'}}</p><div class="tabs"><button *ngFor="let g of grades" (click)="selectGrade(g)" [class.active]="grade===g">G{{g}}</button></div><article *ngFor="let p of visible"><strong>{{p.name}}</strong><small>G{{p.grade}} · Rank {{p.historicalRank || 'Unassigned'}}</small><p>{{p.style}} {{p.preference}}</p><p *ngIf="p.description">{{p.description}}</p><small>{{p.team || 'Available'}}</small><p role="alert" *ngIf="missedId===p.id">{{message}}</p><button *ngIf="!p.team && canPick(v) && v.draftGrade===p.grade" [disabled]="busy" (click)="pick(p)">Confirm & lock player</button></article><p *ngIf="!visible.length">No players in this grade.</p></ng-container></ng-container></section>`,styles:[`.secret{position:relative}.secret input{padding-right:48px;margin:0}.secret button.eye{display:grid;place-items:center;position:absolute;right:2px;top:50%;transform:translateY(-50%);width:40px;height:40px;padding:0;background:transparent;color:#28576d;border:0}.eye:focus-visible{outline:2px solid #275e73}.signin{margin-top:16px}.locked{color:#b42318;font-weight:600}.problem,[role=alert]{color:#b42318;font-weight:400}.fixture{padding:12px 0;border-top:1px solid #cadde6}section{max-width:780px;margin:auto;padding:16px;color:#16354c}form,article{border:1px solid #c7dbe7;border-radius:10px;padding:16px;margin:10px 0}label{display:block;margin:12px 0}input,select{display:block;width:100%;box-sizing:border-box;padding:12px;border:1px solid #a7bdce;border-radius:6px}button{padding:10px;border:1px solid #006b91;border-radius:6px;background:white;color:#006b91}form button,.active{background:#285b71;color:white}button:disabled{opacity:.5}header{background:#006b91;color:white;text-align:center;padding:16px;border-radius:10px}header{display:grid;grid-template-columns:1fr 1fr;gap:16px;align-items:center}.identity,.live-roster{min-width:0;overflow-wrap:anywhere}.live-roster{background:white;color:#16354c;text-align:left;padding:12px;border-radius:8px}.live-roster h3{margin:0 0 8px}.roster-row{display:grid;grid-template-columns:42px 1fr;gap:6px;padding:6px 0;border-bottom:1px solid #dce8ef}.pending{color:#52697b;font-size:12px}.captain-name{font-weight:bold}@media(max-width:380px){header{grid-template-columns:1fr}}header img{width:70px;height:70px;object-fit:contain;background:white}small{display:block;color:#52697b}.tabs{display:flex;flex-wrap:wrap;gap:6px}article p{margin:6px 0}`]})
export class CaptainComponent implements OnInit, OnDestroy {
  rosterComplete(names: string[]): boolean { return names.every(Boolean); }
 events:{id:string;name:string}[]=[];id='';phone='';message='';busy=false;view:View|null=null;grade=2;
 pin='';pinConfirm='';pinError='';
 private requests=new Subscription(); private timer:any; private polling=false; sound=false;
 private headers(){return {headers:{'X-Captain-Token':this.view?.token??''}};}
 private submission=0;
 order:number[]=[];
 lineupError='';
 slotLabel(i:number,s:number){
  return i<s?'Singles '+(i+1):'Doubles '+(Math.floor((i-s)/2)+1)+' · Player '+((i-s)%2+1);
 }
 swap(i:number,j:number){
  const k=this.order.indexOf(j);
  if(k>=0)[this.order[i],this.order[k]]=[this.order[k],this.order[i]];
 }
 submit(l:Lineup){
  if(!this.view||this.busy||l.own||!confirm('Lock lineup for SRR '+l.round+'? This cannot be changed.'))return;
  const token=this.view.token;
  this.submission++;
  this.busy=true;
  this.lineupError='';
  this.requests.add(this.http.post<View>(this.url+'/'+encodeURIComponent(this.id)+'/captain/lineup',
   {round:l.round,order:this.order},this.headers()).pipe(timeout(20000)).subscribe({
    next:v=>{if(this.view?.token!==token)return;this.busy=false;this.apply(v);},
    error:e=>{if(this.view?.token!==token)return;this.busy=false;this.lineupError=e.status===409?'Another update was saved. Review and retry.':'Check lineup status before retrying.';this.cdr.detectChanges();}
   }));
 }
 private apply(v:View){
  if(this.view && this.view.draftGrade!==v.draftGrade){this.missedId=this.message="";}
  if(this.view?.pinRound!==v.pinRound||this.view?.pinState!==v.pinState||!v.pinState){
   this.pin=this.pinConfirm=this.pinError='';
  }
  if(v.pinState)this.order=[];

  if(v.lineup&&(v.lineup.own||this.view?.lineup?.round!==v.lineup.round||this.view?.token!==v.token)){
   this.order=v.lineup.own??v.rosterNames.map((_,i)=>i);
   this.lineupError='';
  }
const was=this.view && this.view.draftGrade===v.draftGrade && this.canPick(this.view);this.view=v;if(!was&&this.canPick(v)){this.grade=v.draftGrade??2;if(this.sound){try{const a=new AudioContext();const o=a.createOscillator();o.connect(a.destination);o.start();o.stop(a.currentTime+.15);o.onended=()=>{void a.close();};}catch{}}}this.cdr.detectChanges();}
 private poll(){if(!this.view||this.busy||this.polling)return;this.polling=true;const request=this.submission;const token=this.view.token;this.requests.add(this.http.get<View>(this.url+'/'+encodeURIComponent(this.id)+'/captain/draft',this.headers()).pipe(timeout(10000)).subscribe({next:v=>{this.polling=false;if(this.view?.token===token&&!this.busy&&request===this.submission)this.apply(v);},error:e=>{this.polling=false;if(this.view?.token!==token)return;if(e.status===401){this.logout();this.message='Session expired. Log in again.';}else this.message='Live refresh interrupted; retrying.';this.cdr.detectChanges();}}));}
 missedId='';
 canPick(v:View){
  const g=v.draftGrade;
  return !!g && !v.teamsLocked && !v.draftPaused && !v.rosterNames[g-1] && (!!v.openDraft || v.activeCaptain===v.captainRank);
 }
 pick(p:Player){if(!this.view||!this.canPick(this.view)||p.grade!==this.view.draftGrade||p.team||this.busy||!confirm('Lock '+p.name+'?'))return;this.submission++;this.busy=true;this.requests.add(this.http.post<View>(this.url+'/'+encodeURIComponent(this.id)+'/captain/pick',{playerId:p.id,grade:p.grade},this.headers()).pipe(timeout(20000)).subscribe({next:v=>{this.busy=false;this.missedId='';this.message='Selection locked.';this.apply(v);},error:e=>{this.busy=false;this.missedId=p.id;this.message=e.error?.message || 'Selection not confirmed. Check live roster before retrying.';this.poll();this.cdr.detectChanges();}}));}

 constructor(private http:HttpClient,private config:AppConfigService,private cdr:ChangeDetectorRef){}
 private get url(){return this.config.apiBaseUrl()+'/team-events';}
 ngOnInit(){this.timer=setInterval(()=>this.poll(),2000);this.requests.add(this.http.get<{id:string;name:string}[]>(this.url+'/captain/events').pipe(timeout(20000)).subscribe({next:e=>{this.events=e;if(e.length===1)this.id=e[0].id;if(!e.length)this.message='No captain events available.';this.cdr.detectChanges();},error:()=>{this.message='Unable to load events. Try refreshing.';this.cdr.detectChanges();}}));}
 ngOnDestroy(){clearInterval(this.timer);this.requests.unsubscribe();}
 get grades(){return Array.from({length:this.view?.teamSize??0},(_,i)=>i+1);}
 get visible(){return (this.view?.players??[]).filter(p=>p.grade===this.grade).sort((a,b)=>(a.historicalRank??999999)-(b.historicalRank??999999));}
 login(){
  if(this.busy||!this.id)return;
  if(!/\d/.test(this.phone)){this.message='Enter the phone shown on your captain card.';return;}
  this.busy=true;this.message='';
  this.requests.add(this.http.post<View>(this.url+'/'+encodeURIComponent(this.id)+'/captain/login',{phone:this.phone}).pipe(timeout(20000)).subscribe({
   next:v=>{this.grade=2;this.busy=false;this.apply(v);},
   error:e=>{this.busy=false;this.message=e.status===401?'Check the event and phone number. Ask the admin to verify your captain card.':'Unable to open the captain portal. Please retry.';this.cdr.detectChanges();}
  }));
 }
 unlock(v:View){
  if(this.busy||!v.pinState)return;
  const create=v.pinState==='CREATE';
  if(!/^[0-9]{4}$/.test(this.pin)){this.pinError='Enter four digits.';return;}
  if(create&&this.pin!==this.pinConfirm){this.pinError='PINs must match.';return;}
  this.busy=true;this.submission++;this.pinError='';
  const body={pin:this.pin,round:v.pinRound,create};
  this.pin=this.pinConfirm='';
  this.requests.add(this.http.post<View>(this.url+'/'+encodeURIComponent(this.id)+'/captain/pin',body,this.headers()).pipe(timeout(20000)).subscribe({
   next:result=>{this.busy=false;this.apply(result);},
   error:e=>{this.busy=false;this.pinError=e.error?.message||'Check the PIN and retry.';this.cdr.detectChanges();}
  }));
 }
 selectGrade(g:number){this.grade=g;this.cdr.detectChanges();}
 logout(){this.missedId='';if(this.view)this.requests.add(this.http.post(this.url+'/'+encodeURIComponent(this.id)+'/captain/logout',{},this.headers()).subscribe({error:()=>{}}));this.pin=this.pinConfirm=this.pinError='';this.order=[];this.view=null;this.phone='';this.message='';this.busy=false;this.cdr.detectChanges();}
}
