import { describe, expect, it, vi } from 'vitest';
import * as investorStore from './investorStore.ts';
import {
  createCourseEnrollmentAtomic,
  sanitizeAdminConfig,
  sanitizeCourseForPublic,
  toPublicCourseEnrollment,
  type AtomicCourseEnrollmentRecord
} from './applicationStore.ts';

describe('sanitizeAdminConfig', () => {
  it('keeps public settings and removes legacy credentials and session data', () => {
    expect(sanitizeAdminConfig({
      customAdminUrl: '/gestion-electromen',
      heroVideoUrl: '/assets/hero.mp4',
      formationsVideoUrl: '/assets/training.mp4',
      isMaintenanceMode: true,
      masterPasswordHash: 'secret-hash',
      masterPasswordHint: 'secret-hint',
      admins: [{ email: 'admin@example.com', assignedPasswordPlainText: 'secret' }],
      activeTokens: { token: { email: 'admin@example.com' } }
    })).toEqual({
      customAdminUrl: '/gestion-electromen',
      heroVideoUrl: '/assets/hero.mp4',
      formationsVideoUrl: '/assets/training.mp4',
      isMaintenanceMode: true,
      isInvestorChatOpen: true,
      masterPasswordHash: '',
      masterPasswordHint: '',
      admins: [],
      activeTokens: {}
    });
  });

  it('preserves boutiques array when present', () => {
    const result = sanitizeAdminConfig({
      customAdminUrl: '/gestion-electromen',
      boutiques: [{ id: 'b-1', name: 'Boutique Ouaga', flag: '🇧🇫', country: 'Burkina Faso' }]
    });
    expect(result.boutiques).toEqual([
      { id: 'b-1', name: 'Boutique Ouaga', flag: '🇧🇫', country: 'Burkina Faso' }
    ]);
  });

  it('preserves academyConfig, tombstones, isInvestmentsOpen, and strips legacy hero mp4 fallback', () => {
    const result = sanitizeAdminConfig({
      customAdminUrl: '/gestion-electromen',
      isInvestmentsOpen: false,
      adminUrlVersion: 3,
      previousAdminUrls: ['/old-admin'],
      deletedProductIds: ['prod-deleted-1'],
      deletedCourseIds: ['course-deleted-1'],
      academyConfig: {
        heroTitle: 'ELECTRO-MEN ACADÉMIQUE',
        heroImageUrl: 'https://sepxmqhqllkseultseis.supabase.co/storage/v1/object/public/electromen-image/uploads/hero.webp',
        updatedAt: '2026-12-22T12:00:00.000Z'
      },
      masterPasswordHash: 'secret',
      masterPasswordSalt: 'salt'
    });
    expect(result.academyConfig).toEqual({
      heroTitle: 'ELECTRO-MEN ACADÉMIQUE',
      heroImageUrl: 'https://sepxmqhqllkseultseis.supabase.co/storage/v1/object/public/electromen-image/uploads/hero.webp',
      updatedAt: '2026-12-22T12:00:00.000Z'
    });
    expect(result.isInvestmentsOpen).toBe(false);
    expect(result.adminUrlVersion).toBe(3);
    expect(result.previousAdminUrls).toEqual(['/old-admin']);
    expect(result.deletedProductIds).toEqual(['prod-deleted-1']);
    expect(result.deletedCourseIds).toEqual(['course-deleted-1']);
    expect(result.heroVideoUrl).toBe('');
    expect(result.formationsVideoUrl).toBe('');
    expect(result.masterPasswordHash).toBe('');
    expect(result).not.toHaveProperty('masterPasswordSalt');
  });
});

describe('course accessUrl protection & atomic enrollment', () => {
  it('strips accessUrl from public course listings while preserving hasAccessUrl boolean', () => {
    const publicCourse = sanitizeCourseForPublic({
      id: 'crs-1',
      title: 'Électronique Pratique',
      price: 25000,
      accessUrl: 'https://private.example.com/cours-secret'
    });

    expect(publicCourse).not.toHaveProperty('accessUrl');
    expect(publicCourse.hasAccessUrl).toBe(true);

    const courseWithoutLink = sanitizeCourseForPublic({
      id: 'crs-2',
      title: 'Formation sans lien',
      price: 0,
      accessUrl: ''
    });
    expect(courseWithoutLink).not.toHaveProperty('accessUrl');
    expect(courseWithoutLink.hasAccessUrl).toBe(false);
    expect(courseWithoutLink).not.toHaveProperty('coursesCount');
    expect(courseWithoutLink).not.toHaveProperty('duration');
  });

  it('reveals accessUrl only when enrollment status is Confirmé and strips receiptTokenHash', () => {
    const base: AtomicCourseEnrollmentRecord = {
      id: 'enr-1',
      reference: 'FRM-10001',
      courseId: 'crs-1',
      courseTitle: 'Électronique Pratique',
      amount: 25000,
      studentName: 'Amina Sawadogo',
      studentPhone: '+22670000001',
      paymentMethod: 'Orange Money',
      status: 'En attente',
      requestedAt: '28/11/2026 10:00',
      receiptTokenHash: 'secret-sha256-hash'
    };

    const pendingView = toPublicCourseEnrollment(base, 'https://private.example.com/cours-secret');
    expect(pendingView).not.toHaveProperty('receiptTokenHash');
    expect(pendingView).not.toHaveProperty('accessUrl');

    const rejectedView = toPublicCourseEnrollment(
      { ...base, status: 'Refusé' },
      'https://private.example.com/cours-secret'
    );
    expect(rejectedView).not.toHaveProperty('accessUrl');

    const confirmedView = toPublicCourseEnrollment(
      { ...base, status: 'Confirmé' },
      'https://private.example.com/cours-secret'
    );
    expect(confirmedView).not.toHaveProperty('receiptTokenHash');
    expect(confirmedView.accessUrl).toBe('https://private.example.com/cours-secret');
  });

  it('deduplicates concurrent/repeated enrollments sharing the same idempotencyKey', async () => {
    const spy = vi.spyOn(investorStore, 'isMemoryStoreActive').mockReturnValue(true);
    try {
      const idem = `idem-test-${Date.now()}`;
      const first = await createCourseEnrollmentAtomic<AtomicCourseEnrollmentRecord>({
        idempotencyKey: idem,
        payWithWallet: false,
        amount: 15000,
        buildEnrollment: () => ({
          id: 'enr-test-1',
          reference: 'FRM-55555',
          idempotencyKey: idem,
          courseId: 'crs-1',
          courseTitle: 'Test Course',
          amount: 15000,
          studentName: 'Boureima Traoré',
          studentPhone: '+22670112233',
          paymentMethod: 'Wave',
          status: 'En attente',
          requestedAt: '28/11/2026 12:00',
          receiptTokenHash: 'hash-abc'
        })
      });
      expect(first.duplicate).toBe(false);

      const second = await createCourseEnrollmentAtomic<AtomicCourseEnrollmentRecord>({
        idempotencyKey: idem,
        payWithWallet: false,
        amount: 15000,
        buildEnrollment: () => ({
          id: 'enr-test-2',
          reference: 'FRM-99999',
          idempotencyKey: idem,
          courseId: 'crs-1',
          courseTitle: 'Test Course',
          amount: 15000,
          studentName: 'Boureima Traoré',
          studentPhone: '+22670112233',
          paymentMethod: 'Wave',
          status: 'En attente',
          requestedAt: '28/11/2026 12:01',
          receiptTokenHash: 'hash-xyz'
        })
      });
      expect(second.duplicate).toBe(true);
      expect(second.enrollment.id).toBe('enr-test-1');
    } finally {
      spy.mockRestore();
    }
  });

  it('persists record deletions and preserves explicit empty arrays without falling back to defaults', async () => {
    const spy = vi.spyOn(investorStore, 'isMemoryStoreActive').mockReturnValue(true);
    try {
      const { deleteApplicationRecord, initializeApplicationStore, readApplicationData, writeApplicationData } =
        await import('./applicationStore.ts');

      await initializeApplicationStore('__nonexistent_test_data__', {});
      await writeApplicationData('products', [
        { id: 'prod-a', name: 'Multimètre A' },
        { id: 'prod-b', name: 'Oscilloscope B' }
      ]);

      expect(await deleteApplicationRecord('products', 'prod-a')).toBe(true);
      expect(await deleteApplicationRecord('products', 'prod-missing')).toBe(false);

      const afterDelete = await readApplicationData<Array<{ id: string; name?: string }>>('products', [{ id: 'fallback' }]);
      expect(afterDelete).toEqual([{ id: 'prod-b', name: 'Oscilloscope B' }]);

      expect(await deleteApplicationRecord('products', 'prod-b')).toBe(true);
      const afterEmpty = await readApplicationData<Array<{ id: string }>>('products', [{ id: 'fallback' }]);
      expect(afterEmpty).toEqual([]);
    } finally {
      spy.mockRestore();
    }
  });
});


