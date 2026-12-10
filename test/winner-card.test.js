import assert from 'node:assert/strict';
import test from 'node:test';

import { winnerCardHtml } from '../src/winner-card.js';

test('winnerCardHtml renders layout elements and escapes all text and attributes', () => {
  const html = winnerCardHtml({
    teamName: 'Reef <script>alert(1)</script> & "Raiders"',
    players: ['Player<1>', "Player'2&"],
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
  assert.match(html, /https:\/\/kaanifn\.pages\.dev\/img\/brand\/kaani-cup-logo\.png/);
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.ok(html.includes('Reef &lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Raiders&quot;'));
  assert.ok(html.includes('Player&lt;1&gt;'));
  assert.ok(html.includes('Player&#39;2&amp;'));
  assert.ok(html.includes('alt="Peely &quot;Gold&quot; &lt;img onerror=1&gt;"'));
  assert.ok(html.includes('alt="Jonesy&#39;s Outfit"'));
  assert.ok(html.includes('src="https://fortnite-api.com/images/peely.png?a=1&amp;b=&quot;2&quot;"'));
});
