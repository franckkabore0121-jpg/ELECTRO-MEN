import { describe, expect, it } from 'vitest';
import {
  evaluatePasswordStrength,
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
      'MonMotDePasse12', // no special
      ' Abc1234!' // leading space
    ]) {
      const res = validateStrongPassword(bad);
      expect(res.isValid).toBe(false);
      expect(res.error).toBe(expectedError);
    }
  });

  it('accepts passwords of 8+ chars containing uppercase, lowercase, digit, and special char', () => {
    expect(validateStrongPassword('Abcd123!').isValid).toBe(true);
    expect(validateStrongPassword('K@bore97').isValid).toBe(true);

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
