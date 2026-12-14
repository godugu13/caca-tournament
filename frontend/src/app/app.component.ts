import { Component } from '@angular/core';
import { NgIf } from '@angular/common';
import { RouterLink, RouterOutlet } from '@angular/router';
import { AdminAccessService } from './services/admin-access.service';
import { ApiService } from './services/api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, NgIf],
  template: `
    <header class="topbar">
      <div class="brand single-brand">
        <div class="logo-box app-logo-31">
          <div class="logo-mark">C3</div>
          <div class="logo-copy">
            <b>CACA 3.0™</b>
            <span>Tournament Management System</span>
            <small>Let’s Play Together</small>
          </div>
        </div>
      </div>
      <nav>
        <a routerLink="/">Dashboard</a>
        <a routerLink="/registrations">Register For</a>
        <a routerLink="/player-score">Player Score</a>
        <a routerLink="/captain">Captain Portal</a>
        <a *ngIf="showTournamentLive" routerLink="/live" class="nav-live-link">🔴 Tournament Day - Live</a>
        <a routerLink="/brackets">Brackets</a>
        <a routerLink="/standings">Standings</a>
        <ng-container *ngIf="isAdmin()">
          <a routerLink="/tournaments">Add Tournament</a>
          <a routerLink="/gameday">Game Day</a>
          <a routerLink="/scores">Scores</a>
          <a routerLink="/audit-history">Audit History</a>
        </ng-container>
        <a *ngIf="admin.canAccessTeamEvent()" routerLink="/team-event">Team Event</a>
        <button *ngIf="admin.isLoggedIn()" type="button" class="nav-btn" (click)="logout()">Admin Logout</button>
        <a *ngIf="!admin.isLoggedIn()" routerLink="/admin-login">Admin Login</a>
      </nav>
    </header>
    <main><router-outlet /></main><footer class="app-footer">© CACA 3.0 owners. All rights reserved.</footer>`
})
export class AppComponent {
  showTournamentLive = false;
  constructor(public admin: AdminAccessService, private api: ApiService) {
    this.clearLegacyAdminLocalStorage();
    this.startKeepAlive();
    this.loadTournamentLiveVisibility();
  }

  private clearLegacyAdminLocalStorage(): void {
    if (sessionStorage.getItem('cacaAdminUnlocked') !== 'true') {
      localStorage.removeItem('cacaAdminUnlocked');
      localStorage.removeItem('cacaAdminPin');
    }
  }
  isAdmin(): boolean { return this.admin.isAdmin(); }
  logout(): void { this.admin.logout(); }
  private startKeepAlive(): void { this.api.ping().subscribe({error:()=>{}}); window.setInterval(()=>this.api.ping().subscribe({error:()=>{}}),60000); }

  private loadTournamentLiveVisibility(): void {
    this.api.dashboardTournaments().subscribe({
      next: items => {
        this.showTournamentLive = (items || []).some(item =>
          !!item.srrStarted &&
          !!item.tournament.liveUrl &&
          (item.tournament.status || '').toUpperCase() !== 'COMPLETED'
        );
      },
      error: () => this.showTournamentLive = false
    });
  }

}
