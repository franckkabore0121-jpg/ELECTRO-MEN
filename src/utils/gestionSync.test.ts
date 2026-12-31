import { describe, expect, it } from 'vitest';
import {
  ALL_GESTION_PERMISSIONS,
  applyGestionDecisionsToCourseEnrollments,
  applyGestionDecisionsToCustomOrders,
  applyGestionDecisionsToFundRequests,
  applyGestionDecisionsToSubscriptions,
  buildGestionUrl,
  getGestionDecisionEntityLabel,
  isProcessedViaGestionWeb,
  sanitizeGestionPermissions,
  type SiteGestionDecision
} from './gestionSync.ts';
import type { CourseEnrollment, FundOperationRequest, ShareSubscription } from '../data/mockData.ts';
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

  it('exposes the 15 allowed gestion permissions and strips catalog product permissions', () => {
    expect(ALL_GESTION_PERMISSIONS).toEqual([
      'access_gestion',
      'view_gestion_audit',
      'view_investments',
      'confirm_investments',
      'view_investor_accounts',
      'close_operations',
      'view_orders',
      'manage_orders',
      'view_payments',
      'confirm_course_payments',
      'confirm_client_payments',
      'confirm_investor_payments',
      'approve_payments',
      'distribute_dividends',
      'manage_profit_distributions'
    ]);
    expect(
      sanitizeGestionPermissions([
        'view_investments',
        'view_investor_accounts',
        'close_operations',
        'confirm_course_payments',
        'confirm_client_payments',
        'confirm_investor_payments',
        'approve_payments',
        'distribute_dividends',
        'manage_profit_distributions',
        'manage_products',
        'publish_products',
        'edit_products',
        'delete_products',
        '__proto__',
        'view_investments'
      ])
    ).toEqual([
      'view_investments',
      'view_investor_accounts',
      'close_operations',
      'confirm_course_payments',
      'confirm_client_payments',
      'confirm_investor_payments',
      'approve_payments',
      'distribute_dividends',
      'manage_profit_distributions'
    ]);
  });

  it('applies gestion_web decisions to fund requests, subscriptions, orders, and course enrollments with provenance', () => {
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
      },
      {
        id: 'enr-1',
        entityType: 'course_enrollment',
        reference: 'FORM-2026-09',
        status: 'confirmed',
        source: 'gestion_web',
        decidedBy: 'manager@electromen.bf',
        decidedAt: '2026-12-28T10:30:00.000Z'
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

    const enrollments: CourseEnrollment[] = [
      {
        id: 'enr-1',
        reference: 'FORM-2026-09',
        courseId: 'course-1',
        courseTitle: 'Électronique Pratique',
        amount: 25000,
        studentName: 'Ibrahim',
        studentPhone: '+22670000003',
        paymentMethod: 'Orange Money',
        status: 'En attente',
        requestedAt: '28/12/2026'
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

    const nextEnrollments = applyGestionDecisionsToCourseEnrollments(enrollments, decisions);
    expect(nextEnrollments[0].status).toBe('Confirmé');
    expect(isProcessedViaGestionWeb(nextEnrollments[0])).toBe(true);
    expect(nextEnrollments[0].validatedBy).toBe('manager@electromen.bf');

    expect(getGestionDecisionEntityLabel('course_enrollment')).toBe('Formation');
    expect(getGestionDecisionEntityLabel('dividend')).toBe('Dividende');
  });
});
