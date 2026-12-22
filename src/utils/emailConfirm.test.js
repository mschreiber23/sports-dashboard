import assert from 'node:assert/strict';
import test from 'node:test';
import { hasAuthCallback, readAuthCallback, siteRedirectUrl } from './emailConfirm.js';

test('a confirmation redirect keeps the session tokens', () => {
  const callback = readAuthCallback('https://shribely.com/#access_token=aaa&refresh_token=bbb&type=signup');
  assert.equal(callback.accessToken, 'aaa');
  assert.equal(callback.refreshToken, 'bbb');
  assert.equal(callback.type, 'signup');
  assert.equal(hasAuthCallback(callback), true);
});

test('a token hash in the query is a confirmation', () => {
  const callback = readAuthCallback('https://shribely.com/auth/confirm?token_hash=hash&type=email');
  assert.equal(callback.tokenHash, 'hash');
  assert.equal(callback.type, 'email');
});

test('an expired link exposes the error text', () => {
  const callback = readAuthCallback('http://localhost:3000/#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired');
  assert.match(callback.error, /expired/);
});

test('a normal home url is not a confirmation', () => {
  const callback = readAuthCallback('https://shribely.com/#/');
  assert.equal(hasAuthCallback(callback), false);
});

test('the live site redirect is the current origin', () => {
  assert.equal(siteRedirectUrl(), 'https://shribely.com/');
});
