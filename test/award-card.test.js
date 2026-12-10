import assert from 'node:assert/strict';
import test from 'node:test';

import { awardCardHtml } from '../src/award-card.js';

test('awardCardHtml renders winner card with two skins and escapes all text and attributes', () => {
  const html = awardCardHtml({
    title: 'WINNER',
    kicker: 'Tournament Champions',
    name: 'Reef <script>alert(1)</script> & "Raiders"',
    subtitle: ['Player<1>', "Player'2&"],
    skins: [
      {
        name: 'Peely "Gold" <img onerror=1>',
        image: 'https://fortnite-api.com/images/peely.png?a=1&b="2"',
      },
      {
        name: "Jonesy's Outfit",
        image: 'https://fortnite-api.com/images/jonesy.png',
      },
    ],
    siteUrl: 'https://kaanifn.pages.dev///',
  });

  assert.match(html, />WINNER</);
  assert.match(html, />Tournament Champions</);
  assert.match(html, /https:\/\/kaanifn\.pages\.dev\/img\/brand\/kaani-cup-logo\.png/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.ok(html.includes('Reef &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Raiders&quot;'));
  assert.ok(html.includes('Player&lt;1&gt;'));
  assert.ok(html.includes('Player&#39;2&amp;'));
  assert.ok(html.includes('<span class="subtitle-sep">&amp;</span>'));
  assert.ok(html.includes('alt="Peely &quot;Gold&quot; &lt;img onerror=1&gt;"'));
  assert.ok(html.includes('alt="Jonesy&#39;s Outfit"'));
  assert.ok(html.includes('src="https://fortnite-api.com/images/peely.png?a=1&amp;b=&quot;2&quot;"'));
  assert.equal((html.match(/class="skin-slot"/g) || []).length, 2);
});

test('awardCardHtml renders MVP card with one skin, single subtitle without separator, and escapes text', () => {
  const html = awardCardHtml({
    title: 'MVP <tag>',
    kicker: 'Most Valuable "Player"',
    name: 'Atoll<Sniper>',
    subtitle: 'Reef & "Raiders"',
    skins: [
      {
        name: 'Fishstick <script>',
        image: 'https://fortnite-api.com/images/fishstick.png',
      },
    ],
    siteUrl: 'https://kaanifn.pages.dev',
  });

  assert.ok(html.includes('>MVP &lt;tag&gt;<'));
  assert.ok(html.includes('>Most Valuable &quot;Player&quot;<'));
  assert.ok(html.includes('>Atoll&lt;Sniper&gt;<'));
  assert.ok(html.includes('>Reef &amp; &quot;Raiders&quot;<'));
  assert.ok(html.includes('alt="Fishstick &lt;script&gt;"'));
  assert.ok(html.includes('src="https://fortnite-api.com/images/fishstick.png"'));
  assert.equal((html.match(/class="skin-slot"/g) || []).length, 1);
  assert.equal(html.includes('class="subtitle-sep"'), false);
});
