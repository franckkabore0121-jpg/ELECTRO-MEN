import { describe, expect, it } from 'vitest';
import {
  hasActiveAvailableInvestmentOffer,
  isInvestmentOfferAvailable,
  type InvestmentProject
} from '../data/mockData.ts';
import {
  OPERATION_FIELD_LIMITS,
  evaluatePasswordStrength,
  validateOperationFieldLengths,
  validatePersonData,
  validateStrictEmail,
  validateStrongPassword
} from './validation.ts';

describe('validateStrictEmail', () => {
  it('accepts genuine personal and corporate email addresses', () => {
    expect(validateStrictEmail('franckkabore0121@gmail.com').isValid).toBe(true);
    expect(validateStrictEmail('moussa.ouedraogo@fasomail.bf').isValid).toBe(true);
    expect(validateStrictEmail('contact@electromen.bf').isValid).toBe(true);
    expect(validateStrictEmail('aminata-traore92@yahoo.fr').isValid).toBe(true);
    expect(validateStrictEmail('k.compaore+ir@proton.me').isValid).toBe(true);
  });

  it('rejects malformed, missing-TLD, or short-TLD emails', () => {
    expect(validateStrictEmail('azerty123@qwerty').isValid).toBe(false);
    expect(validateStrictEmail('test@test.c').isValid).toBe(false);
    expect(validateStrictEmail('nom prenom@gmail.com').isValid).toBe(false);
    expect(validateStrictEmail('invalide@@gmail.com').isValid).toBe(false);
    expect(validateStrictEmail('a@gmail.com').isValid).toBe(false);
  });

  it('rejects gibberish, keyboard mash, bogus domains, and disposable email services', () => {
    expect(validateStrictEmail('kjhgfdsa@abc.com').isValid).toBe(false);
    expect(validateStrictEmail('azerty123@gmail.com').isValid).toBe(false);
    expect(validateStrictEmail('qsdflkjh@yahoo.fr').isValid).toBe(false);
    expect(validateStrictEmail('aaaaaaa@gmail.com').isValid).toBe(false);
    expect(validateStrictEmail('12345678@gmail.com').isValid).toBe(false);
    expect(validateStrictEmail('ibrahim@yopmail.com').isValid).toBe(false);
    expect(validateStrictEmail('ibrahim@mailinator.com').isValid).toBe(false);
    expect(validateStrictEmail('ibrahim@example.com').isValid).toBe(false);
    expect(validateStrictEmail('ibrahim@domain.test').isValid).toBe(false);
  });
});

describe('evaluatePasswordStrength & validateStrongPassword', () => {
  it('rejects passwords shorter than 8 chars or missing any required character class with the exact French error', () => {
    const expectedError =
      'Mot de passe invalide : utilisez au moins 8 caractères avec majuscule, minuscule, chiffre et caractère spécial.';

    for (const bad of [
      'Abc!123', // 7 chars
      'monmotdepasse1!', // no uppercase
      'MONMOTDEPASSE1!', // no lowercase
      'MonMotDePasse!!', // no digit
      'MonMotDePasse12' // no special
    ]) {
      const res = validateStrongPassword(bad);
      expect(res.isValid).toBe(false);
      expect(res.error).toBe(expectedError);
    }

    const edgeSpace = validateStrongPassword(' Abc1234!');
    expect(edgeSpace.isValid).toBe(false);
    expect(edgeSpace.error).toBe(
      'Mot de passe invalide : supprimez les espaces en début ou fin de mot de passe.'
    );
  });

  it('accepts Franck@012138, Franck_@012138 and all standard special characters', () => {
    expect(validateStrongPassword('Franck@012138').isValid).toBe(true);
    expect(validateStrongPassword('Franck_@012138').isValid).toBe(true);

    for (const symbol of ['@', '!', '#', '$', '%', '*', '?', '_', '-']) {
      const res = validateStrongPassword(`K${symbol}b0re97`);
      expect(res.isValid, `Expected symbol "${symbol}" to be accepted`).toBe(true);
    }

    // When personal data matches, return the specific personal-data message (never the missing-class error)
    const personalCheck = validateStrongPassword('Franck@012138', {
      email: 'franckkabore0121@gmail.com',
      firstName: 'Franck',
      lastName: 'Kabore'
    });
    expect(personalCheck.isValid).toBe(false);
    expect(personalCheck.error).toBe(
      'Mot de passe invalide : ne réutilisez pas votre nom, prénom ou adresse e-mail.'
    );
  });

  it('accepts strong passwords and rejects predictable, sequential, or personal-token passwords', () => {
    expect(validateStrongPassword('B0bo#M7k!').isValid).toBe(true);
    expect(validateStrongPassword('K@bore97').isValid).toBe(true);

    // Reject weak common password, weak substring, sequential run, and personal token
    expect(validateStrongPassword('Abcd123!').isValid).toBe(false);
    expect(validateStrongPassword('Motdepasse1!').isValid).toBe(false);
    expect(validateStrongPassword('Electromen9!').isValid).toBe(false);
    expect(
      validateStrongPassword('Kabore97!', { email: 'kabore.franck@gmail.com', firstName: 'Franck', lastName: 'Kabore' }).isValid
    ).toBe(false);
    expect(
      validateStrongPassword('Jean#M7k!', { email: 'jean.ouedraogo@gmail.com', firstName: 'Jean', lastName: 'Ouedraogo' }).isValid
    ).toBe(false);

    const tresFort = evaluatePasswordStrength('F@s0-K@b0re!2026#Ir');
    expect(tresFort.isValid).toBe(true);
    expect(tresFort.level).toBe('tres_fort');
    expect(tresFort.score).toBe(4);
  });
});

describe('validatePersonData', () => {
  it('enforces strict email rules inside full identity validation', () => {
    expect(
      validatePersonData({
        lastName: 'Ouedraogo',
        firstName: 'Ibrahim',
        email: 'kjhgfdsa@abc.com',
        phone: '70123456'
      }).isValid
    ).toBe(false);

    expect(
      validatePersonData({
        lastName: 'Ouedraogo',
        firstName: 'Ibrahim',
        email: 'ibrahim.ouedraogo@fasomail.bf',
        phone: '70123456'
      }).isValid
    ).toBe(true);
  });
});

const buildSampleOffer = (overrides: Partial<InvestmentProject> = {}): InvestmentProject => ({
  id: 'op-1',
  ref: 'OP-1',
  title: 'Extension Atelier Ouaga',
  category: 'Électronique',
  categoryStyle: 'gold',
  yield: '12%',
  yieldType: 'Annuel',
  description: 'Extension technique',
  duration: '12 mois',
  risk: 'Modéré',
  riskColor: 'amber',
  targetAmount: 1000000,
  collectedAmount: 0,
  percent: 0,
  distribution: 'Trimestrielle',
  investorsCount: 0,
  isPublished: true,
  offerStatus: 'Ouvert',
  sharePrice: 10000,
  availableShares: 100,
  subscribedShares: 20,
  ...overrides
});

describe('hasActiveAvailableInvestmentOffer', () => {
  it('returns false when no offers exist or when offers are closed, suspended, draft, unpriced, or sold out', () => {
    expect(hasActiveAvailableInvestmentOffer([])).toBe(false);
    expect(hasActiveAvailableInvestmentOffer([buildSampleOffer({ isPublished: false })])).toBe(false);
    expect(hasActiveAvailableInvestmentOffer([buildSampleOffer({ offerStatus: 'Brouillon' })])).toBe(false);
    expect(hasActiveAvailableInvestmentOffer([buildSampleOffer({ offerStatus: 'Suspendu' })])).toBe(false);
    expect(hasActiveAvailableInvestmentOffer([buildSampleOffer({ offerStatus: 'Fermé' })])).toBe(false);
    expect(
      hasActiveAvailableInvestmentOffer([
        buildSampleOffer({ availableShares: 50, subscribedShares: 50 })
      ])
    ).toBe(false);
    expect(hasActiveAvailableInvestmentOffer([buildSampleOffer({ sharePrice: 0 })])).toBe(false);
  });

  it('returns true as soon as at least one published open offer has remaining shares and positive price', () => {
    const closed = buildSampleOffer({ id: 'op-closed', offerStatus: 'Fermé' });
    const open = buildSampleOffer({ id: 'op-open', offerStatus: 'Ouvert', availableShares: 10, subscribedShares: 4 });
    expect(isInvestmentOfferAvailable(closed)).toBe(false);
    expect(isInvestmentOfferAvailable(open)).toBe(true);
    expect(hasActiveAvailableInvestmentOffer([closed, open])).toBe(true);
  });
});

describe('validateOperationFieldLengths', () => {
  it('accepts long description and objective up to shared POST/PUT limit and flags overflow with counts', () => {
    const longText = 'A'.repeat(3500);
    expect(
      validateOperationFieldLengths({
        description: longText,
        objective: longText
      }).isValid
    ).toBe(true);

    const tooLong = 'B'.repeat(OPERATION_FIELD_LIMITS.description + 5);
    const res = validateOperationFieldLengths({
      description: tooLong,
      objective: tooLong
    });
    expect(res.isValid).toBe(false);
    expect(res.invalidFields.map((f) => f.field)).toEqual(['description', 'objective']);
    expect(res.error).toContain('Description');
    expect(res.error).toContain('Objectif');
  });
});
