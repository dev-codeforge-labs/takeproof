import { Routes } from '@angular/router';
import { EvidenceComponent } from './evidence/evidence.component';
import { FailuresComponent } from './failures/failures.component';
import { ProjectComponent } from './project/project.component';
import { RunComponent } from './run/run.component';
import { SessionComponent } from './session/session.component';
import { SettingsComponent } from './settings/settings.component';
import { TestsComponent } from './tests/tests.component';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'project' },
  { path: 'project', component: ProjectComponent },
  { path: 'session', component: SessionComponent },
  { path: 'tests', component: TestsComponent },
  { path: 'run', component: RunComponent },
  { path: 'evidence', component: EvidenceComponent },
  { path: 'failures', component: FailuresComponent },
  { path: 'settings', component: SettingsComponent },
  { path: '**', redirectTo: 'project' },
];
