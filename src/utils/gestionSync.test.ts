import { describe, expect, it } from 'vitest';
import {
  ALL_GESTION_PERMISSIONS,
  applyGestionDecisionsToCustomOrders,
  applyGestionDecisionsToFundRequests,
  applyGestionDecisionsToSubscriptions,
  buildGestionUrl,
  isProcessedViaGestionWeb,
  sanitizeGestionPermissions,
  type SiteGestionDecision
} from './gestionSync.ts';
import type { FundOperationRequest, ShareSubscription } from '../data/mockData.ts';
import type { CustomOrderRecord } from '../components/CustomOrderModal.tsx';

describe('gestionSync helpers', () => {
  it('builds a safe /gestion URL and blocks unsafe schemes', () => {
    expect(buildGestionUrl('https://electromen-site-officiel.vercel.app/')).toBe(
      'https://electromen-site-officiel.vercel.app/gestion'
    );
    expect(buildGestionUrl('https://example.bf/custom/path')).toBe('https://example.bf/gestion');
    expect(buildGestionUrl('javascript:alert(1)')).toBe(
      'https://electromen-site-officiel.vercel.app/gestion'
    );
    expect(buildGestionUrl('')).toBe('https://electromen-site-officiel.vercel.app/gestion');
  });

  it('sanitizes permissions strictly to the 5 allowed gestion permissions', () => {
    expect(ALL_GESTION_PERMISSIONS).toEqual([
      'view_investments',
      'confirm_investments',
      'view_orders',
      'manage_orders',
      'view_payments'
    ]);
    expect(
      sanitizeGestionPermissions([
        'view_investments',
        'confirm_investments',
        'manage_products',
        '__proto__',
        'view_investments'
      ])
    ).toEqual(['view_investments', 'confirm_investments']);
  });

  it('applies gestion_web decisions to fund requests, subscriptions, and orders with provenance', () => {
    const decisions: SiteGestionDecision[] = [
      {
        id: 'fund-1',
        entityType: 'fund_request',
        reference: 'DEP-100',
        status: 'confirmed',
        source: 'gestion_web',
        decidedBy: 'manager@electromen.bf',
        decidedAt: '2026-12-28T10:15:00.000Z'
      },
      {
        id: 'sub-1',
        entityType: 'subscription',
        status: 'rejected',
        source: 'gestion_web',
        decidedBy: 'Fatou Diallo',
        decidedAt: '2026-12-28T10:20:00.000Z',
        rejectionReason: 'Justificatif illisible'
      },
      {
        id: 'ord-1',
        entityType: 'order',
        reference: 'CMD-2026-01',
        status: 'traitee',
        source: 'gestion_web',
        decidedBy: 'manager@electromen.bf',
        decidedAt: '2026-12-28T10:25:00.000Z',
        note: 'Colis remis au client'
      }
    ];

    const fundRequests: FundOperationRequest[] = [
      {
        id: 'fund-1',
        reference: 'DEP-100',
        type: 'depot',
        amount: 50000,
        investorId: 'inv-1',
        investorName: 'Moussa',
        investorEmail: 'moussa@test.bf',
        investorPhone: '+22670000000',
        requestedAt: '28/12/2026',
        status: 'En attente',
        adminWhatsApp: '+22665484738'
      }
    ];

    const subscriptions: ShareSubscription[] = [
      {
        id: 'sub-1',
        investorName: 'Awa',
        investorEmail: 'awa@test.bf',
        investorPhone: '+22670000001',
        shares: 2,
        sharePrice: 50000,
        totalAmount: 100000,
        status: 'pending_admin',
        requestedAt: '28/12/2026'
      }
    ];

    const orders: CustomOrderRecord[] = [
      {
        id: 'ord-1',
        reference: 'CMD-2026-01',
        customerName: 'Salif',
        customerPhone: '+22670000002',
        domain: 'electronique',
        articleTitle: 'Oscilloscope',
        description: 'Modèle 100MHz',
        quantity: 1,
        status: 'nouvelle',
        source: 'boutique',
        createdAt: '2026-12-28T08:00:00.000Z'
      }
    ];

    const nextFunds = applyGestionDecisionsToFundRequests(fundRequests, decisions);
    expect(nextFunds[0].status).toBe('Confirmé');
    expect(isProcessedViaGestionWeb(nextFunds[0])).toBe(true);
    expect(nextFunds[0].validatedBy).toBe('manager@electromen.bf');

    const nextSubs = applyGestionDecisionsToSubscriptions(subscriptions, decisions);
    expect(nextSubs[0].status).toBe('rejected');
    expect(isProcessedViaGestionWeb(nextSubs[0])).toBe(true);
    expect(nextSubs[0].validatedBy).toBe('Fatou Diallo');
    expect(nextSubs[0].rejectionReason).toBe('Justificatif illisible');

    const nextOrders = applyGestionDecisionsToCustomOrders(orders, decisions);
    expect(nextOrders[0].status).toBe('traitee');
    expect(isProcessedViaGestionWeb(nextOrders[0])).toBe(true);
    expect(nextOrders[0].validatedBy).toBe('manager@electromen.bf');
    expect(nextOrders[0].adminNote).toBe('Colis remis au client');
  });
});
