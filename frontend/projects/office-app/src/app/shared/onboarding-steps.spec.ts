import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { PassoOnboarding } from '../core/api';
import { testI18n } from '../../testing/i18n';
import { OnboardingSteps } from './onboarding-steps';

const passos: PassoOnboarding[] = [
  { numero: 1, codigo: 'CLIENTE', feito: true },
  { numero: 2, codigo: 'SOLICITACAO', feito: false },
  { numero: 3, codigo: 'ENVIO', feito: false },
];

@Component({ imports: [OnboardingSteps], template: `<app-onboarding-steps [passos]="passos" />` })
class Host {
  readonly passos = passos;
}

describe('OnboardingSteps', () => {
  it('marca o passo feito e leva cada passo pendente para a tela certa', async () => {
    TestBed.configureTestingModule({ imports: [Host, testI18n()], providers: [provideRouter([])] });
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;

    expect(root.querySelector('[data-step=CLIENTE]')!.classList.contains('steps__done')).toBe(true);
    expect(root.querySelector('[data-step=CLIENTE] a')).toBeNull();
    expect(root.querySelector('[data-step=SOLICITACAO]')!.classList.contains('steps__done')).toBe(false);
    expect(root.querySelector('[data-step=SOLICITACAO] a')!.getAttribute('href')).toBe('/solicitacoes/nova');
    expect(root.querySelector('[data-step=ENVIO] a')!.getAttribute('href')).toBe('/solicitacoes');
    expect(root.querySelector('ol')!.getAttribute('aria-label')).toBeTruthy();
  });
});
