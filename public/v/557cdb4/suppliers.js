// SPDX-License-Identifier: GPL-3.0-or-later
// Links that search a shop for a part number. Plain searches: the site gets nothing for them and tells the shop nothing else.
const SHOPS = [
  ['DigiKey', (q) => `https://www.digikey.com/en/products/result?keywords=${q}`],
  ['Mouser', (q) => `https://www.mouser.com/c/?q=${q}`],
  ['Waytek', (q) => `https://www.waytekwire.com/search?query=${q}`],
];

// [{ shop, url }], or none when the text cannot be a part number.
export function searches(partNumber) {
  const part = String(partNumber || '').trim().replace(/\s+/g, ' ');
  if (part.length < 3 || part.length > 60 || !/\d/.test(part)) return [];
  return SHOPS.map(([shop, url]) => ({ shop, url: url(encodeURIComponent(part)) }));
}

// Null when there is nothing to search for.
export function shopLinks(partNumber) {
  const found = searches(partNumber);
  if (!found.length) return null;
  const box = document.createElement('span');
  box.className = 'shops';
  for (const { shop, url } of found)
    box.append(Object.assign(document.createElement('a'), { textContent: shop, href: url, target: '_blank', rel: 'noopener noreferrer', title: `Search ${shop} for ${partNumber.trim()}` }));
  return box;
}
