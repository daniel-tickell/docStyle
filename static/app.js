'use strict';

const BlockEmbed = Quill.import('blots/block/embed');

// ═══ State ═══════════════════════════════════════════════════════════════════
let quill;
let wmImageData    = null;
let currentImgType   = 'banner';
let currentThemeName = '';
let pageBgImageData  = null;

// ── Google Drive state ──
let driveClientId   = localStorage.getItem('docstyle_drive_client_id') || '';
let driveFileId     = localStorage.getItem('docstyle_drive_file_id')    || null;
let driveToken      = null;
let driveTokenClient = null;
let driveSaving     = false;
let driveSaveTimer  = null;

// ═══ Layout Image Blot (banner / sidebar) ════════════════════════════════════
class LayoutImageBlot extends BlockEmbed {
  static create(value) {
    const node = super.create();
    node.setAttribute('data-layout', value.layout || 'banner');
    node.setAttribute('contenteditable', 'false');
    const img = document.createElement('img');
    img.src = value.src || '';
    img.alt = value.layout || '';
    node.appendChild(img);
    return node;
  }
  static value(node) {
    return {
      src:    node.querySelector('img')?.src || '',
      layout: node.getAttribute('data-layout') || 'banner',
    };
  }
}
LayoutImageBlot.blotName  = 'layoutImage';
LayoutImageBlot.tagName   = 'div';
LayoutImageBlot.className = 'ql-layout-image';
Quill.register(LayoutImageBlot);

// ═══ Raw HTML Blot ════════════════════════════════════════════════════════════
// Quill 1.3.7 strips <table> through Delta conversion — this blot stores
// arbitrary HTML opaquely so tables render with full inline styling.
class RawHtmlBlot extends BlockEmbed {
  static create(html) {
    const node = super.create();
    node.setAttribute('contenteditable', 'false');
    node.innerHTML = html;
    return node;
  }
  static value(node) { return node.innerHTML; }
}
RawHtmlBlot.blotName  = 'rawHtml';
RawHtmlBlot.tagName   = 'div';
RawHtmlBlot.className = 'ql-raw-html';
Quill.register(RawHtmlBlot);

// ═══ Page Break Blot ══════════════════════════════════════════════════════════
class PageBreakBlot extends BlockEmbed {
  static create() {
    const node = super.create();
    node.setAttribute('contenteditable', 'false');
    return node;
  }
  static value() { return true; }
}
PageBreakBlot.blotName  = 'pageBreak';
PageBreakBlot.tagName   = 'div';
PageBreakBlot.className = 'ql-page-break';
Quill.register(PageBreakBlot);

function insertPageBreak() {
  if (!quill) return;
  const range = quill.getSelection(true);
  quill.insertEmbed(range.index, 'pageBreak', true);
  quill.setSelection(range.index + 1, 0);
}

// ═══ Image type config ════════════════════════════════════════════════════════
const IMG_TYPE_CONFIG = {
  banner: {
    desc:      'Wide header image — spans full page width',
    width: 768, height: 320,
    styleHint: 'wide cinematic panoramic banner, landscape orientation, dramatic atmospheric lighting, high detail',
  },
  sidebar: {
    desc:      'Tall image — floats beside document text',
    width: 320, height: 640,
    styleHint: 'tall portrait format, vertical composition, editorial illustration, detailed artwork',
  },
  background: {
    desc:      'Full-page background texture or scene',
    width: 512, height: 512,
    styleHint: 'textured background, soft muted atmospheric scene, subtle depth, low contrast, faded, painterly',
  },
};

// ═══ Themes ══════════════════════════════════════════════════════════════════
const THEMES = {
  // ── Space Marines ──────────────────────────────────────────────────────
  ultramarines: {
    name: 'Ultramarines',
    headingFont: 'Lato, sans-serif', bodyFont: "'Open Sans', sans-serif",
    h1Color: '#1565C0', h2Color: '#1976D2', bodyColor: '#212121', accentColor: '#C8860A',
    fontSize: '11', lineHeight: '1.65', h1Decoration: 'underline', h2Decoration: '', paraSpacing: '0.5em',
  },
  bloodAngels: {
    name: 'Blood Angels',
    headingFont: "'Crimson Text', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#8B0000', h2Color: '#C62828', bodyColor: '#1a0000', accentColor: '#C8860A',
    fontSize: '12', lineHeight: '1.75', h1Decoration: 'overline', h2Decoration: 'italic', paraSpacing: '0.6em',
  },
  darkAngels: {
    name: 'Dark Angels',
    headingFont: 'Merriweather, serif', bodyFont: 'Merriweather, serif',
    h1Color: '#1B3A1F', h2Color: '#2E5E35', bodyColor: '#0d1a0f', accentColor: '#8B7355',
    fontSize: '11', lineHeight: '1.65', h1Decoration: 'left-bar', h2Decoration: '', paraSpacing: '0.5em',
  },
  spaceWolves: {
    name: 'Space Wolves',
    headingFont: "'Playfair Display', serif", bodyFont: 'Merriweather, serif',
    h1Color: '#37474F', h2Color: '#546E7A', bodyColor: '#0d1520', accentColor: '#8B7355',
    fontSize: '12', lineHeight: '1.7', h1Decoration: 'underline', h2Decoration: '', paraSpacing: '0.55em',
  },
  imperialFists: {
    name: 'Imperial Fists',
    headingFont: 'Montserrat, sans-serif', bodyFont: "'Open Sans', sans-serif",
    h1Color: '#B8860B', h2Color: '#E6A817', bodyColor: '#1a1400', accentColor: '#F9A825',
    fontSize: '11', lineHeight: '1.65', h1Decoration: 'uppercase', h2Decoration: '', paraSpacing: '0.5em',
  },
  ironHands: {
    name: 'Iron Hands',
    headingFont: 'Inter, sans-serif', bodyFont: 'Roboto, sans-serif',
    h1Color: '#424242', h2Color: '#616161', bodyColor: '#0d0d0d', accentColor: '#9E9E9E',
    fontSize: '11', lineHeight: '1.65', h1Decoration: 'left-bar', h2Decoration: 'left-bar', paraSpacing: '0.5em',
  },
  salamanders: {
    name: 'Salamanders',
    headingFont: 'Lato, sans-serif', bodyFont: 'Lato, sans-serif',
    h1Color: '#1a365d', h2Color: '#2b6cb0', bodyColor: '#1a1a1a', accentColor: '#2b6cb0',
    fontSize: '11', lineHeight: '1.65', h1Decoration: '', h2Decoration: '', paraSpacing: '0.5em',
  },
  ravenGuard: {
    name: 'Raven Guard',
    headingFont: 'Raleway, sans-serif', bodyFont: "'Open Sans', sans-serif",
    h1Color: '#212121', h2Color: '#424242', bodyColor: '#0d0d0d', accentColor: '#B0BEC5',
    fontSize: '11', lineHeight: '1.75', h1Decoration: '', h2Decoration: '', paraSpacing: '0.6em',
  },
  whiteScars: {
    name: 'White Scars',
    headingFont: 'Montserrat, sans-serif', bodyFont: "'Open Sans', sans-serif",
    h1Color: '#C62828', h2Color: '#E53935', bodyColor: '#0d0d14', accentColor: '#B0BEC5',
    fontSize: '11', lineHeight: '1.65', h1Decoration: 'underline', h2Decoration: '', paraSpacing: '0.5em',
  },
  blackTemplars: {
    name: 'Black Templars',
    headingFont: "'Playfair Display', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#C8860A', h2Color: '#8B6914', bodyColor: '#0d0d0d', accentColor: '#C8860A',
    fontSize: '12', lineHeight: '1.7', h1Decoration: 'centered', h2Decoration: '', paraSpacing: '0.55em',
  },

  // ── Chaos Space Marines ────────────────────────────────────────────────
  thousandSons: {
    name: 'Thousand Sons',
    headingFont: "'Playfair Display', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#283593', h2Color: '#3949AB', bodyColor: '#0f0d1f', accentColor: '#D4AF37',
    fontSize: '11.5', lineHeight: '1.75', h1Decoration: 'highlight', h2Decoration: 'left-bar', paraSpacing: '0.55em',
  },
  deathGuard: {
    name: 'Death Guard',
    headingFont: "'Crimson Text', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#558B2F', h2Color: '#689F38', bodyColor: '#141a08', accentColor: '#6D4C41',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'overline', h2Decoration: '', paraSpacing: '0.6em',
  },
  worldEaters: {
    name: 'World Eaters',
    headingFont: 'Impact, "Arial Black", sans-serif', bodyFont: 'Arial, Helvetica, sans-serif',
    h1Color: '#B71C1C', h2Color: '#D32F2F', bodyColor: '#1a0000', accentColor: '#8B6914',
    fontSize: '11', lineHeight: '1.55', h1Decoration: 'uppercase', h2Decoration: 'uppercase', paraSpacing: '0.4em',
  },
  emperorsChildren: {
    name: "Emperor's Children",
    headingFont: "Raleway, sans-serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#6A1B9A', h2Color: '#8E24AA', bodyColor: '#130a1f', accentColor: '#C8860A',
    fontSize: '12', lineHeight: '1.8', h1Decoration: 'centered', h2Decoration: 'italic', paraSpacing: '0.7em',
  },
  nightLords: {
    name: 'Night Lords',
    headingFont: 'Inter, sans-serif', bodyFont: 'Roboto, sans-serif',
    h1Color: '#1A237E', h2Color: '#283593', bodyColor: '#07091f', accentColor: '#2979FF',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'left-bar', h2Decoration: '', paraSpacing: '0.5em',
  },
  ironWarriors: {
    name: 'Iron Warriors',
    headingFont: 'Inter, sans-serif', bodyFont: "'Open Sans', sans-serif",
    h1Color: '#546E7A', h2Color: '#78909C', bodyColor: '#0d1015', accentColor: '#F9A825',
    fontSize: '11', lineHeight: '1.65', h1Decoration: 'left-bar', h2Decoration: 'left-bar', paraSpacing: '0.5em',
  },
  wordBearers: {
    name: 'Word Bearers',
    headingFont: "'Crimson Text', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#5D1A1A', h2Color: '#7B2424', bodyColor: '#0f0808', accentColor: '#8B7355',
    fontSize: '12', lineHeight: '1.7', h1Decoration: 'overline', h2Decoration: '', paraSpacing: '0.55em',
  },
  alphaLegion: {
    name: 'Alpha Legion',
    headingFont: 'Raleway, sans-serif', bodyFont: 'Roboto, sans-serif',
    h1Color: '#00695C', h2Color: '#00796B', bodyColor: '#071510', accentColor: '#78909C',
    fontSize: '11', lineHeight: '1.7', h1Decoration: '', h2Decoration: '', paraSpacing: '0.5em',
  },

  // ── Chaos Gods ─────────────────────────────────────────────────────────
  khorne: {
    name: 'Khorne',
    headingFont: 'Impact, "Arial Black", sans-serif', bodyFont: 'Arial, Helvetica, sans-serif',
    h1Color: '#8B0000', h2Color: '#B71C1C', bodyColor: '#100000', accentColor: '#8B6914',
    fontSize: '11', lineHeight: '1.5', h1Decoration: 'uppercase', h2Decoration: 'uppercase', paraSpacing: '0.4em',
  },
  tzeentch: {
    name: 'Tzeentch',
    headingFont: "Raleway, sans-serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#4527A0', h2Color: '#7B1FA2', bodyColor: '#0a0720', accentColor: '#E91E63',
    fontSize: '12', lineHeight: '1.8', h1Decoration: 'highlight', h2Decoration: 'italic', paraSpacing: '0.65em',
  },
  nurgle: {
    name: 'Nurgle',
    headingFont: "'Crimson Text', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#33691E', h2Color: '#558B2F', bodyColor: '#0f1508', accentColor: '#5D4037',
    fontSize: '11', lineHeight: '1.75', h1Decoration: 'overline', h2Decoration: '', paraSpacing: '0.7em',
  },
  slaanesh: {
    name: 'Slaanesh',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#AD1457', h2Color: '#C2185B', bodyColor: '#130a15', accentColor: '#78909C',
    fontSize: '12', lineHeight: '1.85', h1Decoration: 'centered', h2Decoration: 'italic', paraSpacing: '0.75em',
  },

  // ── Xenos ──────────────────────────────────────────────────────────────
  aeldari: {
    name: 'Aeldari',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#4A148C', h2Color: '#6A1B9A', bodyColor: '#12102a', accentColor: '#00838F',
    fontSize: '12', lineHeight: '1.85', h1Decoration: 'centered', h2Decoration: 'italic', paraSpacing: '0.7em',
  },
  drukhari: {
    name: 'Drukhari',
    headingFont: 'Raleway, sans-serif', bodyFont: 'Inter, sans-serif',
    h1Color: '#6A1B9A', h2Color: '#9C27B0', bodyColor: '#080010', accentColor: '#78909C',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'left-bar', h2Decoration: '', paraSpacing: '0.5em',
  },
  orks: {
    name: 'Orks',
    headingFont: 'Impact, "Arial Black", sans-serif', bodyFont: 'Arial, Helvetica, sans-serif',
    h1Color: '#1B5E20', h2Color: '#2E7D32', bodyColor: '#0a0f0a', accentColor: '#F9A825',
    fontSize: '11', lineHeight: '1.55', h1Decoration: 'uppercase', h2Decoration: 'uppercase', paraSpacing: '0.4em',
  },
  necrons: {
    name: 'Necrons',
    headingFont: 'Inter, sans-serif', bodyFont: 'Roboto, sans-serif',
    h1Color: '#00695C', h2Color: '#00796B', bodyColor: '#0d1f1e', accentColor: '#26A69A',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'left-bar', h2Decoration: 'left-bar', paraSpacing: '0.5em',
  },
  tyranids: {
    name: 'Tyranids',
    headingFont: "'Crimson Text', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#4A148C', h2Color: '#6A1B9A', bodyColor: '#0f0820', accentColor: '#9E9D24',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'overline', h2Decoration: '', paraSpacing: '0.5em',
  },
  tau: {
    name: "T'au",
    headingFont: 'Inter, sans-serif', bodyFont: "'Open Sans', sans-serif",
    h1Color: '#455A64', h2Color: '#546E7A', bodyColor: '#0a1015', accentColor: '#00ACC1',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'underline', h2Decoration: '', paraSpacing: '0.5em',
  },
  genestealerCults: {
    name: 'Genestealer Cults',
    headingFont: "'Crimson Text', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#6A1B9A', h2Color: '#1565C0', bodyColor: '#0f0820', accentColor: '#1565C0',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'left-bar', h2Decoration: '', paraSpacing: '0.5em',
  },
  leaguesOfVotann: {
    name: 'Leagues of Votann',
    headingFont: 'Montserrat, sans-serif', bodyFont: 'Merriweather, serif',
    h1Color: '#BF360C', h2Color: '#D84315', bodyColor: '#1a0f00', accentColor: '#8B6914',
    fontSize: '11', lineHeight: '1.65', h1Decoration: 'underline', h2Decoration: '', paraSpacing: '0.5em',
  },

  // ── Imperium (non-Space Marines) ────────────────────────────────────────
  admech: {
    name: 'Adeptus Mechanicus',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#8B0000', h2Color: '#B71C1C', bodyColor: '#0f0808', accentColor: '#8B6914',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'overline', h2Decoration: 'left-bar', paraSpacing: '0.5em',
  },
  astraMilitarum: {
    name: 'Astra Militarum',
    headingFont: 'Lato, sans-serif', bodyFont: "'Open Sans', sans-serif",
    h1Color: '#558B2F', h2Color: '#689F38', bodyColor: '#0f180a', accentColor: '#8D6E63',
    fontSize: '11', lineHeight: '1.65', h1Decoration: 'underline', h2Decoration: '', paraSpacing: '0.5em',
  },
  sistersBattle: {
    name: 'Sisters of Battle',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#C62828', h2Color: '#E53935', bodyColor: '#0f0808', accentColor: '#C8860A',
    fontSize: '12', lineHeight: '1.75', h1Decoration: 'overline', h2Decoration: '', paraSpacing: '0.6em',
  },
  greyKnights: {
    name: 'Grey Knights',
    headingFont: 'Raleway, sans-serif', bodyFont: 'Roboto, sans-serif',
    h1Color: '#546E7A', h2Color: '#78909C', bodyColor: '#0d1015', accentColor: '#283593',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'left-bar', h2Decoration: '', paraSpacing: '0.5em',
  },
  custodes: {
    name: 'Adeptus Custodes',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#D4AF37', h2Color: '#F9A825', bodyColor: '#100a00', accentColor: '#8B0000',
    fontSize: '12', lineHeight: '1.75', h1Decoration: 'centered', h2Decoration: '', paraSpacing: '0.6em',
  },
  deathwatch: {
    name: 'Deathwatch',
    headingFont: 'Inter, sans-serif', bodyFont: "'Open Sans', sans-serif",
    h1Color: '#37474F', h2Color: '#546E7A', bodyColor: '#080d10', accentColor: '#78909C',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'left-bar', h2Decoration: '', paraSpacing: '0.5em',
  },

  // ── Age of Sigmar ──────────────────────────────────────────────────────
  stormcastEternals: {
    name: 'Stormcast Eternals',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#D4AF37', h2Color: '#1565C0', bodyColor: '#0f1020', accentColor: '#1565C0',
    fontSize: '12', lineHeight: '1.75', h1Decoration: 'centered', h2Decoration: '', paraSpacing: '0.6em',
  },
  nighthaunt: {
    name: 'Nighthaunt',
    headingFont: "Raleway, sans-serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#00ACC1', h2Color: '#00BCD4', bodyColor: '#0a1515', accentColor: '#00BCD4',
    fontSize: '11', lineHeight: '1.8', h1Decoration: 'centered', h2Decoration: 'italic', paraSpacing: '0.65em',
  },
  ossiarchBonereapers: {
    name: 'Ossiarch Bonereapers',
    headingFont: "Merriweather, serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#8D6E63', h2Color: '#A1887F', bodyColor: '#100d08', accentColor: '#5D4037',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'overline', h2Decoration: '', paraSpacing: '0.55em',
  },
  seraphon: {
    name: 'Seraphon',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#00695C', h2Color: '#00897B', bodyColor: '#071510', accentColor: '#D4AF37',
    fontSize: '12', lineHeight: '1.8', h1Decoration: 'centered', h2Decoration: '', paraSpacing: '0.65em',
  },
  sylvaneth: {
    name: 'Sylvaneth',
    headingFont: 'Merriweather, serif', bodyFont: "'EB Garamond', serif",
    h1Color: '#2E7D32', h2Color: '#388E3C', bodyColor: '#0a1208', accentColor: '#4E342E',
    fontSize: '11', lineHeight: '1.75', h1Decoration: 'underline', h2Decoration: '', paraSpacing: '0.6em',
  },
  fyreslayers: {
    name: 'Fyreslayers',
    headingFont: 'Montserrat, sans-serif', bodyFont: "'Open Sans', sans-serif",
    h1Color: '#E65100', h2Color: '#F4511E', bodyColor: '#1a0a00', accentColor: '#D4AF37',
    fontSize: '11', lineHeight: '1.6', h1Decoration: 'uppercase', h2Decoration: '', paraSpacing: '0.5em',
  },
  kharadronOverlords: {
    name: 'Kharadron Overlords',
    headingFont: 'Montserrat, sans-serif', bodyFont: 'Roboto, sans-serif',
    h1Color: '#8B6914', h2Color: '#A07C1A', bodyColor: '#0a1015', accentColor: '#546E7A',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'left-bar', h2Decoration: '', paraSpacing: '0.5em',
  },
  daughtersOfKhaine: {
    name: 'Daughters of Khaine',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#8B0000', h2Color: '#6A1B9A', bodyColor: '#0f0510', accentColor: '#6A1B9A',
    fontSize: '12', lineHeight: '1.75', h1Decoration: 'overline', h2Decoration: 'italic', paraSpacing: '0.6em',
  },
  idonethDeekin: {
    name: 'Idoneth Deepkin',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#01579B', h2Color: '#0277BD', bodyColor: '#07101a', accentColor: '#00695C',
    fontSize: '12', lineHeight: '1.8', h1Decoration: 'centered', h2Decoration: 'italic', paraSpacing: '0.65em',
  },
  soulblightGravelords: {
    name: 'Soulblight Gravelords',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#B71C1C', h2Color: '#4A148C', bodyColor: '#0f0505', accentColor: '#4A148C',
    fontSize: '12', lineHeight: '1.75', h1Decoration: 'overline', h2Decoration: 'italic', paraSpacing: '0.6em',
  },
  fleshEaterCourts: {
    name: 'Flesh-eater Courts',
    headingFont: "Merriweather, serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#5D4037', h2Color: '#795548', bodyColor: '#100d06', accentColor: '#6D4C41',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'overline', h2Decoration: '', paraSpacing: '0.55em',
  },
  skaven: {
    name: 'Skaven',
    headingFont: "'Crimson Text', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#5D4037', h2Color: '#33691E', bodyColor: '#100d08', accentColor: '#33691E',
    fontSize: '11', lineHeight: '1.65', h1Decoration: 'overline', h2Decoration: '', paraSpacing: '0.5em',
  },
  ironjawz: {
    name: 'Ironjawz',
    headingFont: 'Impact, "Arial Black", sans-serif', bodyFont: 'Arial, Helvetica, sans-serif',
    h1Color: '#1B5E20', h2Color: '#E65100', bodyColor: '#0a0f08', accentColor: '#E65100',
    fontSize: '11', lineHeight: '1.55', h1Decoration: 'uppercase', h2Decoration: 'uppercase', paraSpacing: '0.4em',
  },
  gloomspiteGitz: {
    name: 'Gloomspite Gitz',
    headingFont: "'Crimson Text', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#6A1B9A', h2Color: '#F9A825', bodyColor: '#0f0820', accentColor: '#F9A825',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'highlight', h2Decoration: '', paraSpacing: '0.55em',
  },
  slavesToDarkness: {
    name: 'Slaves to Darkness',
    headingFont: "Merriweather, serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#37474F', h2Color: '#5D1A1A', bodyColor: '#0a0d10', accentColor: '#5D1A1A',
    fontSize: '11', lineHeight: '1.7', h1Decoration: 'left-bar', h2Decoration: '', paraSpacing: '0.5em',
  },
  maggotkinNurgle: {
    name: 'Maggotkin of Nurgle',
    headingFont: "'Crimson Text', serif", bodyFont: "'EB Garamond', serif",
    h1Color: '#558B2F', h2Color: '#9E9D24', bodyColor: '#0f1808', accentColor: '#9E9D24',
    fontSize: '11', lineHeight: '1.75', h1Decoration: 'overline', h2Decoration: '', paraSpacing: '0.65em',
  },
  hedonitesSlaanesh: {
    name: 'Hedonites of Slaanesh',
    headingFont: "'Playfair Display', serif", bodyFont: "'Crimson Text', serif",
    h1Color: '#AD1457', h2Color: '#6A1B9A', bodyColor: '#130a15', accentColor: '#6A1B9A',
    fontSize: '12', lineHeight: '1.85', h1Decoration: 'centered', h2Decoration: 'italic', paraSpacing: '0.75em',
  },
  disciplesTzeentch: {
    name: 'Disciples of Tzeentch',
    headingFont: 'Raleway, sans-serif', bodyFont: "'Crimson Text', serif",
    h1Color: '#1565C0', h2Color: '#E91E63', bodyColor: '#070a1a', accentColor: '#E91E63',
    fontSize: '12', lineHeight: '1.8', h1Decoration: 'highlight', h2Decoration: 'italic', paraSpacing: '0.65em',
  },
};

function applyTheme(name) {
  const t = THEMES[name];
  if (!t) return;

  setVal('headingFont',   t.headingFont);
  setVal('bodyFont',      t.bodyFont);
  setVal('h1Decoration',  t.h1Decoration);
  setVal('h2Decoration',  t.h2Decoration);
  setVal('paraSpacing',   t.paraSpacing);
  setRange('fontSize',    t.fontSize,    'fontSizeLabel',    v => v + 'pt');
  setRange('lineHeight',  t.lineHeight,  'lineHeightLabel',  v => parseFloat(v).toFixed(2));
  setColor('headingColor', t.h1Color);
  setColor('h2Color',      t.h2Color || t.accentColor);
  setColor('bodyColor',    t.bodyColor);
  setColor('accentColor',  t.accentColor);

  document.querySelectorAll('.theme-chip').forEach(b => b.classList.remove('active'));
  const chip = document.querySelector(`.theme-chip[data-theme="${name}"]`);
  if (chip) chip.classList.add('active');

  currentThemeName = t.name;
  applyCustomStyle();
  showToast('Theme: ' + t.name, 'success');
}

function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val;
}
function setRange(id, val, labelId, fmt) {
  const el = document.getElementById(id);
  if (el) el.value = val;
  const lbl = document.getElementById(labelId);
  if (lbl) lbl.textContent = fmt(val);
}
function setColor(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = val;
}

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function h1DecorationCSS(type, color) {
  switch (type) {
    case 'underline':  return `border-bottom: 2px solid ${color}; padding-bottom: 4px;`;
    case 'overline':   return `border-bottom: 1px solid ${color}; border-top: 1px solid ${color}; padding: 6px 0;`;
    case 'left-bar':   return `border-left: 5px solid ${color}; padding-left: 12px;`;
    case 'uppercase':  return `text-transform: uppercase; letter-spacing: 2px;`;
    case 'centered':   return `text-align: center;`;
    case 'highlight':  return `background: ${hexToRgba(color, 0.12)}; padding: 4px 10px; border-radius: 3px;`;
    default:           return '';
  }
}

function h2DecorationCSS(type, color) {
  switch (type) {
    case 'underline':  return `border-bottom: 1px solid ${color}; padding-bottom: 2px;`;
    case 'left-bar':   return `border-left: 3px solid ${color}; padding-left: 8px;`;
    case 'uppercase':  return `text-transform: uppercase; letter-spacing: 1px;`;
    case 'italic':     return `font-style: italic;`;
    default:           return '';
  }
}

function applyCustomStyle() {
  const headingFont  = document.getElementById('headingFont').value;
  const bodyFont     = document.getElementById('bodyFont').value;
  const fontSize     = document.getElementById('fontSize').value;
  const lineHeight   = document.getElementById('lineHeight').value;
  const headingColor = document.getElementById('headingColor').value;
  const h2Color      = document.getElementById('h2Color').value;
  const bodyColor    = document.getElementById('bodyColor').value;
  const accentColor  = document.getElementById('accentColor').value;
  const h1Dec        = document.getElementById('h1Decoration').value;
  const h2Dec        = document.getElementById('h2Decoration').value;
  const paraSpacing  = document.getElementById('paraSpacing').value;
  const cardRadius   = document.getElementById('cardRadius')?.value || '8';

  const css = `
    .ql-editor {
      font-family: ${bodyFont} !important;
      font-size: ${fontSize}pt !important;
      line-height: ${lineHeight} !important;
      color: ${bodyColor} !important;
    }
    .ql-editor p { margin-bottom: ${paraSpacing}; }
    .ql-editor h1 {
      font-family: ${headingFont} !important;
      color: ${headingColor} !important;
      ${h1DecorationCSS(h1Dec, headingColor)}
    }
    .ql-editor h2 {
      font-family: ${headingFont} !important;
      color: ${h2Color} !important;
      ${h2DecorationCSS(h2Dec, h2Color)}
    }
    .ql-editor h3 {
      font-family: ${headingFont} !important;
      color: ${h2Color} !important;
      font-size: 1.05em !important;
    }
    .ql-editor blockquote {
      border-left-color: ${accentColor} !important;
      color: ${hexToRgba(bodyColor, 0.75)} !important;
      font-style: italic;
      background: ${hexToRgba(accentColor, 0.05)};
      padding: 8px 12px;
    }
    .ql-editor a { color: ${accentColor} !important; }
    .ql-editor code {
      background: ${hexToRgba(accentColor, 0.1)} !important;
      color: ${accentColor} !important;
    }
    .ql-editor hr {
      border: none;
      border-top: 1px solid ${hexToRgba(bodyColor, 0.2)};
      margin: 1.2em 0;
    }
    .ql-editor table {
      border-collapse: collapse !important;
      width: 100% !important;
      margin: 1em 0 !important;
      font-size: 0.95em !important;
    }
    .ql-editor th {
      background: ${hexToRgba(h2Color, 0.12)} !important;
      color: ${h2Color} !important;
      font-weight: 700 !important;
      padding: 7px 10px !important;
      border: 1px solid ${hexToRgba(h2Color, 0.3)} !important;
      text-align: left !important;
    }
    .ql-editor td {
      padding: 6px 10px !important;
      border: 1px solid ${hexToRgba(bodyColor, 0.15)} !important;
      vertical-align: top !important;
    }
    .ql-editor tr:nth-child(even) td {
      background: ${hexToRgba(h2Color, 0.04)} !important;
    }
  `;

  let styleEl = document.getElementById('docThemeStyle');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'docThemeStyle';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = css;
}

// ═══ Init ════════════════════════════════════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
  initEditor();
  pollImageModelStatus();
  fetchAiModels();

  // Restore collapsed state for panel sections using Bootstrap Collapse
  ['themeContent', 'magazineContent'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    if (localStorage.getItem('docstyle_collapsed_' + id) === '1') {
      el.classList.remove('show');
      const btn = document.querySelector(`[data-bs-target="#${id}"]`);
      if (btn) btn.setAttribute('aria-expanded', 'false');
    }
    el.addEventListener('hidden.bs.collapse', () =>
      localStorage.setItem('docstyle_collapsed_' + id, '1'));
    el.addEventListener('shown.bs.collapse', () =>
      localStorage.setItem('docstyle_collapsed_' + id, '0'));
  });

  setInterval(() => {
    if (quill) {
      localStorage.setItem('docstyle_autosave', quill.root.innerHTML);
      if (driveToken) saveToDrive();
    }
  }, 30_000);

  const saved = localStorage.getItem('docstyle_autosave');
  if (saved) {
    setTimeout(() => {
      if (confirm('Restore your last autosaved document?')) {
        quill.clipboard.dangerouslyPasteHTML(saved);
      }
    }, 600);
  }

  // Restore Drive client ID and prep token client (no popup yet)
  if (driveClientId) {
    document.getElementById('driveClientIdInput').value = driveClientId;
    // Init token client once GIS is ready; retry if not loaded yet
    const tryInit = () => {
      if (window.google?.accounts?.oauth2) {
        _initDriveTokenClient(driveClientId);
      } else {
        setTimeout(tryInit, 500);
      }
    };
    tryInit();
  }
});

function initEditor() {
  quill = new Quill('#editor', {
    theme: 'snow',
    modules: { toolbar: '#toolbar' },
    placeholder: 'Start writing your document…',
  });
  quill.clipboard.dangerouslyPasteHTML(
    '<h1>Untitled Document</h1>' +
    '<p>Start writing here. Pick a <strong>Theme</strong> on the right to instantly style your document,' +
    ' or fine-tune fonts, colors, and heading styles manually.</p>'
  );
  // Override the toolbar image button to use a local file picker
  quill.getModule('toolbar').addHandler('image', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = e => {
        const range = quill.getSelection(true);
        quill.insertEmbed(range.index, 'image', e.target.result);
        quill.setSelection(range.index + 1);
      };
      reader.readAsDataURL(file);
    };
    input.click();
  });

  // Intercept paste: convert markdown to HTML before inserting
  quill.root.addEventListener('paste', (e) => {
    const text = e.clipboardData && e.clipboardData.getData('text/plain');
    if (!text) return;
    const looksLikeMd = /^\s*\|/.test(text)
                     || /^\s*(#{1,6}\s|[-*]\s|\d+\.\s|\*\*|__|`|>)/.test(text);
    if (!looksLikeMd) return;
    e.preventDefault();
    // stopImmediatePropagation is required: Quill also binds its paste handler
    // to quill.root, so stopPropagation alone won't prevent it from running.
    e.stopImmediatePropagation();
    const range = quill.getSelection() || { index: quill.getLength() - 1, length: 0 };
    if (range.length) quill.deleteText(range.index, range.length);
    quill.insertEmbed(range.index, 'rawHtml', _aiTextToHtml(text));
    quill.setSelection(range.index + 1, 0);
  }, true);

  // Debounced Drive save — 5 s after user stops typing
  quill.on('text-change', () => {
    clearTimeout(driveSaveTimer);
    if (driveToken) driveSaveTimer = setTimeout(saveToDrive, 5000);
  });
}

// ═══ Page settings ═══════════════════════════════════════════════════════════
function updatePageSize() {
  const pc = document.getElementById('pageContainer');
  pc.classList.remove('size-letter', 'size-legal');
  const v = document.getElementById('pageSizeSelect').value;
  if (v !== 'a4') pc.classList.add(`size-${v}`);
}

function updateMargins() {
  const pc = document.getElementById('pageContainer');
  pc.classList.remove('margin-narrow', 'margin-wide');
  const v = document.getElementById('marginSelect').value;
  if (v !== 'normal') pc.classList.add(`margin-${v}`);
}

function updatePageBg() {
  document.getElementById('pageContainer').style.backgroundColor =
    document.getElementById('pageBgColor').value;
}

function setPageBg(color) {
  document.getElementById('pageBgColor').value = color;
  document.getElementById('pageContainer').style.backgroundColor = color;
}

// ═══ Watermark ═══════════════════════════════════════════════════════════════
function toggleWatermark() {
  const on = document.getElementById('watermarkEnabled').checked;
  document.getElementById('watermarkControls').style.display = on ? 'block' : 'none';
  if (on) updateWatermark();
  else clearWatermark();
}

function switchWatermarkType() {
  const t = document.querySelector('input[name="wmType"]:checked').value;
  document.getElementById('wmTextOptions').style.display  = t === 'text'  ? 'block' : 'none';
  document.getElementById('wmImageOptions').style.display = t === 'image' ? 'block' : 'none';
  updateWatermark();
}

function loadWatermarkImage() {
  const f = document.getElementById('wmImageFile').files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = e => { wmImageData = e.target.result; updateWatermark(); };
  reader.readAsDataURL(f);
}

function clearWatermark() {
  document.getElementById('watermarkOverlay').innerHTML = '';
}

function updateWatermark() {
  const overlay = document.getElementById('watermarkOverlay');
  overlay.innerHTML = '';
  if (!document.getElementById('watermarkEnabled').checked) return;
  const type = document.querySelector('input[name="wmType"]:checked').value;
  if (type === 'text') renderTextWatermark(overlay);
  else renderImageWatermark(overlay);
}

function renderTextWatermark(overlay) {
  const text    = document.getElementById('wmText').value || 'WATERMARK';
  const color   = document.getElementById('wmColor').value;
  const font    = document.getElementById('wmFont').value;
  const size    = parseInt(document.getElementById('wmSize').value);
  const opacity = parseInt(document.getElementById('wmOpacity').value) / 100;
  const angle   = parseInt(document.getElementById('wmAngle').value);
  const tiled   = document.getElementById('wmTiled').checked;

  const pc = document.getElementById('pageContainer');
  const W = pc.offsetWidth  || 794;
  const H = pc.offsetHeight || 1123;

  const baseStyle = `font-size:${size}px;color:${color};opacity:${opacity};font-family:${font};font-weight:bold;transform:rotate(${angle}deg);`;

  if (tiled) {
    const gap = size * 2.5;
    const cols = Math.ceil(W / gap) + 3;
    const rows = Math.ceil(H / gap) + 3;
    for (let r = -1; r < rows; r++) {
      for (let c = -1; c < cols; c++) {
        const el = document.createElement('div');
        el.className = 'wm-text-item';
        el.textContent = text;
        el.style.cssText = `left:${c * gap}px; top:${r * gap}px; ${baseStyle}`;
        overlay.appendChild(el);
      }
    }
  } else {
    const el = document.createElement('div');
    el.className = 'wm-text-item';
    el.textContent = text;
    el.style.cssText = `top:50%; left:50%; transform:translate(-50%,-50%) rotate(${angle}deg); ${baseStyle}`;
    overlay.appendChild(el);
  }
}

function renderImageWatermark(overlay) {
  if (!wmImageData) return;
  const pos     = document.getElementById('wmImagePos').value;
  const size    = parseInt(document.getElementById('wmImageSize').value);
  const opacity = parseInt(document.getElementById('wmImageOpacity').value) / 100;

  const img = document.createElement('img');
  img.src = wmImageData;
  img.className = 'wm-image';
  img.style.width   = `${size}%`;
  img.style.opacity = opacity;

  const posMap = {
    center:      'top:50%; left:50%; transform:translate(-50%,-50%);',
    topleft:     'top:16px; left:16px;',
    topright:    'top:16px; right:16px;',
    bottomleft:  'bottom:16px; left:16px;',
    bottomright: 'bottom:16px; right:16px;',
  };
  img.style.cssText += posMap[pos] || posMap.center;
  overlay.appendChild(img);
}

// ═══ Cards (HTML table implementation) ═══════════════════════════════════════
const CARD_COLORS = {
  default: { h: '#1a237e', b: '#f0f4ff', bo: 'rgba(26,35,126,.3)',  t: '#0d1540', a: '#1a237e' },
  red:     { h: '#c0392b', b: '#fdf2f2', bo: '#e74c3c',             t: '#7f1d1d', a: '#c0392b' },
  orange:  { h: '#c2410c', b: '#fef3e8', bo: '#f97316',             t: '#7c2d12', a: '#c2410c' },
  blue:    { h: '#1a5fb4', b: '#eff6ff', bo: '#3b82f6',             t: '#1e3a5f', a: '#1a5fb4' },
  green:   { h: '#15803d', b: '#f0fdf4', bo: '#22c55e',             t: '#14532d', a: '#15803d' },
  purple:  { h: '#7c3aed', b: '#faf5ff', bo: '#a855f7',             t: '#4c1d95', a: '#7c3aed' },
  teal:    { h: '#0f766e', b: '#f0fdfa', bo: '#14b8a6',             t: '#134e4a', a: '#0f766e' },
  slate:   { h: '#1e293b', b: '#f8fafc', bo: '#64748b',             t: '#1e293b', a: '#475569' },
};

function _cardHTML(variant, title, body) {
  const c = CARD_COLORS[variant] || CARD_COLORS.blue;
  const e = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  return (
    `<table style="width:100%;border-collapse:collapse;margin:0.5em 0;` +
      `border:1.5px solid ${c.bo};font-family:inherit;">` +
      `<thead><tr>` +
        `<th style="background:${c.h};color:#fff;padding:8px 14px;` +
          `font-weight:700;font-size:0.85em;letter-spacing:0.02em;text-align:left;` +
          `border-top-left-radius:6px;border-top-right-radius:6px;">${e(title)}</th>` +
      `</tr></thead>` +
      `<tbody><tr>` +
        `<td style="padding:10px 14px 12px;border-left:4px solid ${c.a};` +
          `background:${c.b};color:${c.t};font-size:0.88em;line-height:1.55;` +
          `border-bottom-left-radius:6px;border-bottom-right-radius:6px;">${e(body)}</td>` +
      `</tr></tbody>` +
    `</table>`
  );
}

// ─── Quick format actions (AI-powered, selection-based) ──────────────────────
async function quickFormatTable() {
  if (!quill) return;
  const range = quill.getSelection();
  if (!range || range.length === 0) { showToast('Select some text first.', 'warning'); return; }
  const text = quill.getText(range.index, range.length).trim();
  if (!text) return;

  const model = document.getElementById('aiWriteModel').value;
  const btn   = document.querySelector('[onclick="quickFormatTable()"]');
  const origLabel = btn.innerHTML;
  setLoading(btn, true, '<i class="bi bi-table me-1"></i>Thinking…');

  const prompt = `Organize the following text into a well-structured HTML table. Do NOT edit, remove, or summarize any of the text — every word must be preserved exactly as written, just reorganized into appropriate rows and columns. Determine appropriate column headers from the content.
Return ONLY a valid HTML <table> with <thead> and <tbody>. Use inline styles: border-collapse:collapse; width:100%; 1px solid #dee2e6 borders on all cells; padding 8px 12px; header background #f1f3f5; header font-weight bold. No explanation, no markdown, no code fences.

Text:
{text}`;

  try {
    const resp = await fetch('/api/ai/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, operation: 'custom', custom_prompt: prompt, model }),
    });
    if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
    const result = (await resp.json()).result || '';
    const match = result.match(/<table[\s\S]*<\/table>/i);
    const html = match ? match[0] : _aiTextToHtml(result);
    quill.deleteText(range.index, range.length);
    quill.insertEmbed(range.index, 'rawHtml', html);
    quill.setSelection(range.index + 1, 0);
    showToast('Table inserted.', 'success');
  } catch (e) {
    showToast('AI error: ' + e.message, 'danger');
  } finally {
    setLoading(btn, false, origLabel);
  }
}

async function quickFormatCard() {
  if (!quill) return;
  const range = quill.getSelection();
  if (!range || range.length === 0) { showToast('Select some text first.', 'warning'); return; }
  const text = quill.getText(range.index, range.length).trim();
  if (!text) return;

  const model   = document.getElementById('aiWriteModel').value;
  const variant = document.getElementById('cardVariant')?.value || 'blue';
  const btn     = document.querySelector('[onclick="quickFormatCard()"]');
  const origLabel = btn.innerHTML;
  setLoading(btn, true, '<i class="bi bi-card-text me-1"></i>Thinking…');

  const prompt = `Read the following text and produce a card with a short title and a body. Do NOT edit, remove, or summarize any of the text — the body must contain every word exactly as written. Only the title may be newly composed (5 words max summarising the topic).
Return exactly two lines, nothing else:
TITLE: <the title>
BODY: <the complete original text, unchanged>

Text:
{text}`;

  try {
    const resp = await fetch('/api/ai/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, operation: 'custom', custom_prompt: prompt, model }),
    });
    if (!resp.ok) throw new Error((await resp.json().catch(() => ({}))).detail || `HTTP ${resp.status}`);
    const result = (await resp.json()).result || '';
    const titleMatch = result.match(/^TITLE:\s*(.+)/im);
    const bodyMatch  = result.match(/^BODY:\s*([\s\S]+)/im);
    const title = titleMatch ? titleMatch[1].trim() : 'Note';
    const body  = bodyMatch  ? bodyMatch[1].trim()  : text;
    const html  = _cardHTML(variant, title, body);
    quill.deleteText(range.index, range.length);
    quill.insertEmbed(range.index, 'rawHtml', html);
    quill.setSelection(range.index + 1, 0);
    showToast('Card inserted.', 'success');
  } catch (e) {
    showToast('AI error: ' + e.message, 'danger');
  } finally {
    setLoading(btn, false, origLabel);
  }
}

function insertCard() {
  if (!quill) return;
  const variant = document.getElementById('cardVariant').value;
  const title   = document.getElementById('cardTitle').value.trim() || 'Card Title';
  const body    = document.getElementById('cardBody').value.trim()  || 'Card content goes here.';
  const cols    = parseInt(document.getElementById('cardCols').value) || 1;

  let html;
  if (cols === 1) {
    html = _cardHTML(variant, title, body);
  } else {
    // Wrap multiple cards in a layout table
    const w   = Math.floor(100 / cols);
    const pad = (i) => i === 0 ? '0 6px 0 0' : (i === cols - 1 ? '0 0 0 6px' : '0 3px');
    const cells = Array.from({ length: cols }, (_, i) => {
      const inner = i === 0
        ? _cardHTML(variant, title, body)
        : _cardHTML(variant, 'Card Title', 'Card content goes here.');
      return `<td style="width:${w}%;vertical-align:top;padding:${pad(i)};border:none;">${inner}</td>`;
    }).join('');
    html = `<table style="width:100%;border-collapse:collapse;margin:0.5em 0;border:none;"><tr>${cells}</tr></table>`;
  }

  const range = quill.getSelection() || { index: quill.getLength() - 1, length: 0 };
  quill.insertEmbed(range.index, 'rawHtml', html);
  quill.setSelection(range.index + 1, 0);

  document.getElementById('cardTitle').value = '';
  document.getElementById('cardBody').value  = '';
  showToast('Card inserted.', 'success');
}

// ═══ Page Border ═════════════════════════════════════════════════════════════
function updatePageBorder() {
  const pc = document.getElementById('pageContainer');
  pc.classList.remove('border-thin', 'border-gothic', 'border-ornate');
  const v = document.getElementById('pageBorderSelect').value;
  if (v !== 'none') pc.classList.add(`border-${v}`);
}

// ═══ Magazine Elements ════════════════════════════════════════════════════════
function _magAccent() { return document.getElementById('accentColor')?.value || '#C8860A'; }
function _magHFont()  { return document.getElementById('headingFont')?.value  || "'Playfair Display', Georgia, serif"; }
function _magBFont()  { return document.getElementById('bodyFont')?.value     || 'inherit'; }

function insertPullQuote() {
  if (!quill) return;
  const range = quill.getSelection();
  let text = 'Your most compelling quote goes here.', insertIdx = range ? range.index : quill.getLength() - 1;
  if (range && range.length > 0) {
    text = quill.getText(range.index, range.length).trim();
    quill.deleteText(range.index, range.length);
    insertIdx = range.index;
  }
  const accent = _magAccent(), hFont = _magHFont();
  const html =
    `<div style="border-top:3px double ${accent};border-bottom:3px double ${accent};padding:20px 32px;margin:24px 0;text-align:center;background:rgba(128,128,128,0.04);">` +
    `<div style="font-size:1.4em;font-style:italic;font-weight:700;color:${accent};line-height:1.4;font-family:${hFont};">&ldquo;${text}&rdquo;</div>` +
    `<div style="font-size:0.72em;margin-top:10px;color:#888;text-transform:uppercase;letter-spacing:0.12em;">&#8212; Source</div></div>`;
  quill.insertEmbed(insertIdx, 'rawHtml', html);
  quill.setSelection(insertIdx + 1);
  showToast('Pull quote inserted.', 'success');
}

function insertLoreBox() {
  if (!quill) return;
  const range = quill.getSelection();
  let text = 'In the grim darkness of the far future, there is only war. Men fight and die in the Emperor\'s name, their sacrifice unmourned by the uncaring stars.';
  let insertIdx = range ? range.index : quill.getLength() - 1;
  if (range && range.length > 0) {
    text = quill.getText(range.index, range.length).trim();
    quill.deleteText(range.index, range.length);
    insertIdx = range.index;
  }
  const accent = _magAccent();
  const html =
    `<div style="border:1px solid #8B7355;border-left:4px solid ${accent};padding:14px 18px;margin:16px 0;background:#fdf9f0;font-family:'Crimson Text',Georgia,serif;">` +
    `<div style="font-size:0.65em;text-transform:uppercase;letter-spacing:0.15em;color:${accent};font-weight:700;font-style:normal;margin-bottom:8px;font-family:Arial,sans-serif;">Codex Extract</div>` +
    `<div style="font-size:0.98em;line-height:1.75;color:#2a1f00;font-style:italic;">${text}</div></div>`;
  quill.insertEmbed(insertIdx, 'rawHtml', html);
  quill.setSelection(insertIdx + 1);
  showToast('Lore box inserted.', 'success');
}

function insertImperialNotice() {
  if (!quill) return;
  const range = quill.getSelection() || { index: quill.getLength() - 1 };
  const html =
    `<div style="border:2px solid #8B6914;padding:16px 20px;margin:16px 0;background:#fffdf5;font-family:'Crimson Text',Georgia,serif;">` +
    `<div style="text-align:center;font-size:0.65em;text-transform:uppercase;letter-spacing:0.18em;color:#8B6914;margin-bottom:10px;font-weight:700;font-family:Arial,sans-serif;">&#9775; Imperial Proclamation &#9775;</div>` +
    `<div style="font-size:1em;color:#2a1f00;line-height:1.7;">By the authority of the God-Emperor of Mankind, let it be known throughout the Imperium that all loyal citizens are required to serve faithfully. Failure to comply shall be considered heresy and punished accordingly.</div>` +
    `<div style="text-align:right;margin-top:12px;font-size:0.8em;color:#8B6914;font-style:italic;">&#8212; Office of the Imperial Administratum</div></div>`;
  quill.insertEmbed(range.index, 'rawHtml', html);
  quill.setSelection(range.index + 1);
  showToast('Imperial notice inserted.', 'success');
}

function insertWarningBox() {
  if (!quill) return;
  const range = quill.getSelection() || { index: quill.getLength() - 1 };
  const html =
    `<div style="border:2px solid #8B0000;padding:12px 16px;margin:16px 0;background:#1a0000;">` +
    `<div style="color:#ff4444;font-size:0.65em;text-transform:uppercase;letter-spacing:0.2em;font-weight:700;margin-bottom:8px;font-family:Arial,sans-serif;">&#9888; CLASSIFIED &#8212; INQUISITORIAL EYES ONLY &#9888;</div>` +
    `<div style="color:#d4a0a0;font-size:0.95em;line-height:1.55;font-family:'Crimson Text',Georgia,serif;">This record has been sealed by order of the Holy Inquisition. Unauthorized access constitutes heresy punishable by servitor-lobotomy or summary execution at the Inquisitor\'s discretion.</div></div>`;
  quill.insertEmbed(range.index, 'rawHtml', html);
  quill.setSelection(range.index + 1);
  showToast('Warning box inserted.', 'success');
}

function insertSectionBanner() {
  if (!quill) return;
  const range = quill.getSelection();
  let text = 'SECTION TITLE', insertIdx = range ? range.index : quill.getLength() - 1;
  if (range && range.length > 0) {
    text = quill.getText(range.index, range.length).trim().toUpperCase();
    quill.deleteText(range.index, range.length);
    insertIdx = range.index;
  }
  const accent = _magAccent(), hFont = _magHFont();
  const html =
    `<div style="background:${accent};color:#fff;padding:10px 20px;margin:16px 0;text-align:center;` +
    `text-transform:uppercase;letter-spacing:0.2em;font-size:0.85em;font-weight:700;font-family:${hFont};">` +
    `<span style="margin:0 12px;opacity:0.55;">&#10022;</span>${text}<span style="margin:0 12px;opacity:0.55;">&#10022;</span></div>`;
  quill.insertEmbed(insertIdx, 'rawHtml', html);
  quill.setSelection(insertIdx + 1);
  showToast('Section banner inserted.', 'success');
}

function insertStatBlock() {
  if (!quill) return;
  const range = quill.getSelection() || { index: quill.getLength() - 1 };
  const accent = _magAccent();
  const th = (v) => `<th style="padding:5px 8px;text-align:center;border:1px solid rgba(255,255,255,0.25);font-size:0.72em;font-weight:700;letter-spacing:0.05em;color:#fff;background:${accent};">${v}</th>`;
  const td = (v) => `<td style="padding:6px 8px;text-align:center;border:1px solid #dee2e6;font-weight:600;">${v}</td>`;
  const html =
    `<div style="margin:16px 0;font-family:Arial,Helvetica,sans-serif;font-size:11pt;">` +
    `<div style="background:${accent};color:#fff;padding:6px 12px;font-weight:700;letter-spacing:0.04em;display:flex;justify-content:space-between;align-items:center;">` +
    `<span>PRIMARIS SPACE MARINE</span><span style="font-size:0.8em;opacity:0.8;">5 models</span></div>` +
    `<table style="width:100%;border-collapse:collapse;"><thead><tr>` +
    `${th('M')}${th('T')}${th('SV')}${th('W')}${th('LD')}${th('OC')}` +
    `</tr></thead><tbody><tr>` +
    `${td('6"')}${td('4')}${td('3+')}${td('2')}${td('6+')}${td('2')}` +
    `</tr></tbody></table>` +
    `<div style="background:#f8f9fa;border:1px solid #dee2e6;border-top:2px solid ${accent};padding:6px 12px;font-size:0.8em;color:#555;">` +
    `<strong style="color:${accent};">ABILITIES:</strong> Adeptus Astartes, Angels of Death, Bolter Discipline</div></div>`;
  quill.insertEmbed(range.index, 'rawHtml', html);
  quill.setSelection(range.index + 1);
  showToast('Stat block inserted.', 'success');
}

function applyDropCap() {
  if (!quill) return;
  const range = quill.getSelection();
  if (!range) { showToast('Click inside a paragraph first.', 'warning'); return; }
  try {
    const [line] = quill.getLine(range.index);
    if (!line) { showToast('No paragraph found at cursor.', 'warning'); return; }
    const lineIndex = quill.getIndex(line);
    const lineText  = quill.getText(lineIndex, line.length()).replace(/\n$/, '');
    if (!lineText.trim()) { showToast('Place cursor in a non-empty paragraph.', 'warning'); return; }
    const accent = _magAccent(), hFont = _magHFont();
    const first  = lineText[0];
    const rest   = lineText.slice(1);
    quill.deleteText(lineIndex, line.length());
    const html =
      `<p style="margin:0;line-height:1.65;overflow:hidden;">` +
      `<span style="float:left;font-size:3.8em;line-height:0.78;font-family:${hFont};font-weight:700;color:${accent};margin:4px 6px 0 0;">${first}</span>` +
      `${rest}</p>`;
    quill.insertEmbed(lineIndex, 'rawHtml', html);
    quill.setSelection(lineIndex + 1);
    showToast('Drop cap applied.', 'success');
  } catch {
    showToast('Place cursor in a text paragraph to apply a drop cap.', 'warning');
  }
}

function insertOrnateDivider() {
  if (!quill) return;
  const range  = quill.getSelection() || { index: quill.getLength() - 1 };
  const accent = _magAccent();
  const line   = `<span style="display:inline-block;height:1px;background:currentColor;vertical-align:middle;">`;
  const html =
    `<div style="text-align:center;margin:20px 0;user-select:none;line-height:1;color:${accent};">` +
    `<span style="display:inline-flex;align-items:center;gap:10px;">` +
    `${line}width:50px;"></span>` +
    `<span style="font-size:1.1em;">&#10022;</span>` +
    `${line}width:18px;"></span>` +
    `<span style="font-size:1.5em;">&#9775;</span>` +
    `${line}width:18px;"></span>` +
    `<span style="font-size:1.1em;">&#10022;</span>` +
    `${line}width:50px;"></span>` +
    `</span></div>`;
  quill.insertEmbed(range.index, 'rawHtml', html);
  quill.setSelection(range.index + 1);
  showToast('Divider inserted.', 'success');
}

function insertTwoColumnLayout() {
  if (!quill) return;
  const range  = quill.getSelection() || { index: quill.getLength() - 1 };
  const accent = _magAccent(), bFont = _magBFont();
  const html =
    `<table style="width:100%;border-collapse:collapse;margin:8px 0;border:none;font-family:${bFont};">` +
    `<tr>` +
    `<td style="width:50%;vertical-align:top;padding:0 14px 0 0;border:none;border-right:1px solid ${accent};">` +
    `<p style="margin:0;">Column one — replace with your content.</p></td>` +
    `<td style="width:50%;vertical-align:top;padding:0 0 0 14px;border:none;">` +
    `<p style="margin:0;">Column two — replace with your content.</p></td>` +
    `</tr></table>`;
  quill.insertEmbed(range.index, 'rawHtml', html);
  quill.setSelection(range.index + 1);
  showToast('Two-column layout inserted.', 'success');
}

// ═══ Templates ═══════════════════════════════════════════════════════════════
const TEMPLATES = {
  blank: '<p></p>',

  report: `<h1>Business Report</h1>
<p><strong>Date:</strong> ${new Date().toLocaleDateString()} &nbsp; <strong>Author:</strong> [Your Name]</p>
<hr>
<h2>Executive Summary</h2>
<p>This report provides an overview of [topic]. Key findings indicate that…</p>
<h2>Background</h2>
<p>The purpose of this report is to…</p>
<h2>Findings</h2>
<ul><li>Finding 1: [details]</li><li>Finding 2: [details]</li><li>Finding 3: [details]</li></ul>
<h2>Recommendations</h2>
<ol><li>Recommendation 1</li><li>Recommendation 2</li></ol>
<h2>Conclusion</h2>
<p>In conclusion…</p>`,

  letter: `<p>${new Date().toLocaleDateString()}</p>
<p><br></p>
<p>[Recipient Name]<br>[Company]<br>[Address]<br>[City, State ZIP]</p>
<p><br></p>
<p>Dear [Recipient Name],</p>
<p><br></p>
<p>I am writing to [purpose of letter]…</p>
<p><br></p>
<p>[Body paragraph.]</p>
<p><br></p>
<p>Thank you for your time and consideration.</p>
<p><br></p>
<p>Sincerely,</p>
<p><br><br></p>
<p>[Your Name]<br>[Title]<br>[Contact]</p>`,

  resume: `<h1 style="text-align:center">[Your Full Name]</h1>
<p style="text-align:center">[email] · [phone] · [location] · [linkedin]</p>
<hr>
<h2>Professional Summary</h2>
<p>[2–3 sentences describing your background, strengths, and goals.]</p>
<h2>Work Experience</h2>
<h3>[Job Title] — [Company]</h3>
<p><em>[Start] – [End] | [Location]</em></p>
<ul><li>Achievement or responsibility 1</li><li>Achievement or responsibility 2</li></ul>
<h2>Education</h2>
<h3>[Degree] in [Field] — [University], [Year]</h3>
<h2>Skills</h2>
<p><strong>Technical:</strong> [skill, skill, skill]</p>
<p><strong>Soft skills:</strong> [skill, skill, skill]</p>`,

  proposal: `<h1>Project Proposal</h1>
<p><strong>To:</strong> [Client] &nbsp; <strong>From:</strong> [Your Name] &nbsp; <strong>Date:</strong> ${new Date().toLocaleDateString()}</p>
<hr>
<h2>Overview</h2>
<p>[Brief description of the project.]</p>
<h2>Problem Statement</h2>
<p>[Describe the problem this proposal addresses.]</p>
<h2>Proposed Solution</h2>
<p>[Describe your approach and methodology.]</p>
<h2>Timeline</h2>
<table border="1" style="width:100%;border-collapse:collapse">
<tr><th>Phase</th><th>Description</th><th>Duration</th></tr>
<tr><td>1</td><td>Discovery &amp; Planning</td><td>2 weeks</td></tr>
<tr><td>2</td><td>Development</td><td>4 weeks</td></tr>
<tr><td>3</td><td>Testing &amp; Launch</td><td>2 weeks</td></tr>
</table>
<h2>Budget</h2>
<p>[Budget breakdown.]</p>
<h2>Next Steps</h2>
<p>[Call to action / contact info.]</p>`,
};

function loadTemplate(name) {
  if (!quill) return;
  quill.clipboard.dangerouslyPasteHTML(TEMPLATES[name] || TEMPLATES.blank);
  showToast('Template loaded: ' + name);
}

// ═══ Document operations ══════════════════════════════════════════════════════
function newDocument() {
  if (confirm('Create a new document? Unsaved content will be lost.')) {
    loadTemplate('blank');
    document.getElementById('watermarkEnabled').checked = false;
    toggleWatermark();
  }
}

function exportHTML() {
  const content     = quill.root.innerHTML;
  const wmHTML      = document.getElementById('watermarkOverlay').innerHTML;
  const pc          = document.getElementById('pageContainer');
  const sizeClass   = [...pc.classList].find(c => c.startsWith('size-'))   || '';
  const marginClass = [...pc.classList].find(c => c.startsWith('margin-')) || '';
  const borderClass = [...pc.classList].find(c => c.startsWith('border-')) || '';
  const themeCSS    = document.getElementById('docThemeStyle')?.textContent || '';
  const pageBg      = pc.style.backgroundColor || '#ffffff';
  const bgOpacity   = pageBgImageData ? (parseInt(document.getElementById('bgOverlayOpacity')?.value || 70) / 100) : null;

  const html = buildExportHTML(content, wmHTML, sizeClass, marginClass, borderClass, themeCSS, pageBg, pageBgImageData, bgOpacity);
  downloadBlob(html, 'document.html', 'text/html');
  showToast('Exported as HTML.', 'success');
}

function printDocument() {
  window.print();
}

function buildExportHTML(content, wmHTML, sizeClass, marginClass, borderClass, themeCSS, pageBg, bgImg, bgOpacity) {
  const bgImgCSS = bgImg
    ? `background-image:linear-gradient(rgba(255,255,255,${bgOpacity}),rgba(255,255,255,${bgOpacity})),url(${bgImg});background-size:cover;background-position:center;`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>Document</title>
<link href="https://cdn.quilljs.com/1.3.7/quill.snow.css" rel="stylesheet">
<style>
body{margin:0;background:#e8eaf0;font-family:'Times New Roman',serif}
.page{background:${pageBg};${bgImgCSS}width:210mm;min-height:297mm;padding:25.4mm;
  margin:32px auto;position:relative;
  box-shadow:0 2px 8px rgba(0,0,0,.18)}
.page.size-letter{width:215.9mm;min-height:279.4mm}
.page.size-legal{width:215.9mm;min-height:355.6mm}
.page.margin-narrow{padding:12.7mm}
.page.margin-wide{padding:38.1mm}
.page.border-thin{box-shadow:0 0 0 1.5px #8B6914,0 1px 3px rgba(0,0,0,.12),0 4px 16px rgba(0,0,0,.10)}
.page.border-gothic{box-shadow:0 0 0 2px #8B6914,0 0 0 7px rgba(139,105,20,.14),0 0 0 9px #8B6914,0 4px 16px rgba(0,0,0,.10)}
.page.border-ornate{box-shadow:0 0 0 1.5px #C8860A,0 0 0 5px rgba(200,134,10,.1),0 0 0 7px #8B6914,0 0 0 10px rgba(139,105,20,.08),0 0 0 12px #C8860A,0 4px 16px rgba(0,0,0,.10)}
.watermark-overlay{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.wm-text-item{position:absolute;white-space:nowrap;user-select:none;transform-origin:center center}
.wm-image{position:absolute}
.ql-editor{padding:0;font-size:11pt;line-height:1.65}
.ql-layout-image{display:block;margin:0.8em 0}
.ql-layout-image img{border-radius:4px;display:block}
.ql-layout-image[data-layout="banner"] img{width:100%}
.ql-layout-image[data-layout="sidebar"]{float:right;width:36%;margin:0 0 1em 1.5em}
.ql-layout-image[data-layout="sidebar"] img{width:100%}
.ql-page-break{display:block;position:relative;border-top:2px dashed #adb5bd;margin:1.5em 0;height:16px}
.ql-page-break::after{content:'Page Break';position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#fff;padding:0 8px;font-size:9px;color:#adb5bd;text-transform:uppercase;letter-spacing:.1em;white-space:nowrap}
${themeCSS}
@media print{
  body{background:none}
  .page{margin:0;box-shadow:none;width:100%!important;padding:15mm!important}
  .watermark-overlay{print-color-adjust:exact;-webkit-print-color-adjust:exact}
}
</style>
</head>
<body>
<div class="page ${sizeClass} ${marginClass} ${borderClass}">
  <div class="watermark-overlay">${wmHTML}</div>
  <div class="ql-editor">${content}</div>
</div>
</body>
</html>`;
}

function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement('a'), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

// ═══ AI Image ══════════════════════════════════════════════════════════════════
function setImgType(type) {
  currentImgType = type;
  document.querySelectorAll('.img-type-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.type === type)
  );
  document.getElementById('imgTypeDesc').textContent = IMG_TYPE_CONFIG[type].desc;
}

function fillPromptFromDoc() {
  const range = quill.getSelection();
  let text = range && range.length > 0
    ? quill.getText(range.index, range.length)
    : quill.getText(0, 200);
  const themeCtx = currentThemeName ? ` — ${currentThemeName} aesthetic` : '';
  document.getElementById('imgPrompt').value = text.trim().slice(0, 400) + themeCtx;
}

async function generateImage() {
  const userPrompt = document.getElementById('imgPrompt').value.trim();
  if (!userPrompt) { showToast('Enter an image prompt first.', 'warning'); return; }

  const cfg     = IMG_TYPE_CONFIG[currentImgType];
  const prompt  = `${userPrompt}, ${cfg.styleHint}`;
  const steps   = parseInt(document.getElementById('imgSteps').value);
  const enhance = document.getElementById('enhancePrompt').checked;

  const btn = document.getElementById('genImgBtn');
  setLoading(btn, true, 'Generating…');
  document.getElementById('imgLoadingIndicator').style.display = 'block';
  document.getElementById('generatedImageContainer').style.display = 'none';

  try {
    const resp = await fetch('/api/ai/image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt, width: cfg.width, height: cfg.height,
        steps, enhance_prompt: enhance, enhancement_model: 'llama3.1:8b',
      }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.detail || `HTTP ${resp.status}`);
    }
    const data = await resp.json();
    document.getElementById('generatedImage').src = data.image;
    document.getElementById('usedPrompt').textContent = 'Prompt: ' + (data.prompt_used || prompt);
    document.getElementById('generatedImageContainer').style.display = 'block';
    document.getElementById('genImgTypeLabel').textContent =
      { banner: 'Banner', sidebar: 'Sidebar', background: 'Background' }[currentImgType];
    document.getElementById('bgOverlayControls').style.display =
      currentImgType === 'background' ? 'block' : 'none';
    updateImgBadge('Ready', 'success');
  } catch (e) {
    showToast('Image error: ' + e.message, 'danger');
    updateImgBadge('Error', 'danger');
  } finally {
    setLoading(btn, false, '<i class="bi bi-stars me-1"></i>Generate');
    document.getElementById('imgLoadingIndicator').style.display = 'none';
  }
}

function insertGeneratedImage() {
  const src = document.getElementById('generatedImage').src;
  if (!src) return;
  if (currentImgType === 'background') {
    setAsBackground(src);
  } else {
    const layout = currentImgType; // 'banner' | 'sidebar'
    const range  = quill.getSelection() || { index: 0 };
    quill.insertEmbed(range.index, 'layoutImage', { src, layout });
    quill.setSelection(range.index + 1);
    showToast(layout === 'banner' ? 'Banner inserted.' : 'Sidebar image inserted — type text beside it.', 'success');
  }
}

function setAsBackground(src) {
  pageBgImageData = src;
  const opacity = parseInt(document.getElementById('bgOverlayOpacity')?.value || 70) / 100;
  const pc = document.getElementById('pageContainer');
  pc.style.backgroundImage   = `linear-gradient(rgba(255,255,255,${opacity}),rgba(255,255,255,${opacity})),url(${src})`;
  pc.style.backgroundSize    = 'cover';
  pc.style.backgroundPosition = 'center';
  showToast('Background image applied. Adjust overlay opacity below.', 'success');
}

function updateBgOverlay() {
  if (!pageBgImageData) return;
  const opacity = parseInt(document.getElementById('bgOverlayOpacity').value) / 100;
  const pc = document.getElementById('pageContainer');
  pc.style.backgroundImage = `linear-gradient(rgba(255,255,255,${opacity}),rgba(255,255,255,${opacity})),url(${pageBgImageData})`;
}

function clearPageBgImage() {
  pageBgImageData = null;
  const pc = document.getElementById('pageContainer');
  pc.style.backgroundImage    = '';
  pc.style.backgroundSize     = '';
  pc.style.backgroundPosition = '';
  document.getElementById('bgOverlayControls').style.display = 'none';
  showToast('Background image cleared.', 'info');
}

function updateImgBadge(text, color) {
  const b = document.getElementById('imgModelStatus');
  b.textContent = text;
  b.className   = `badge bg-${color}`;
  b.style.fontSize = '9px';
}

async function pollImageModelStatus() {
  try {
    const resp = await fetch('/api/image-model-status');
    const data = await resp.json();
    if (data.loaded) {
      updateImgBadge('Ready', 'success');
    } else if (data.loading) {
      updateImgBadge('Loading…', 'warning');
      setTimeout(pollImageModelStatus, 3000);
    } else {
      updateImgBadge('SDXL-Turbo', 'secondary');
    }
  } catch {
    updateImgBadge('SDXL-Turbo', 'secondary');
  }
}

// ═══ Utility ═════════════════════════════════════════════════════════════════
function setLoading(btn, loading, label) {
  if (loading) {
    btn.classList.add('btn-loading');
    btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>' + label;
  } else {
    btn.classList.remove('btn-loading');
    btn.innerHTML = label;
  }
}


function showToast(msg, type = 'info') {
  const toastEl  = document.getElementById('notifToast');
  const toastMsg = document.getElementById('toastMsg');
  toastMsg.textContent = msg;
  const colors = { info: '', success: 'bg-success text-white', warning: 'bg-warning text-dark', danger: 'bg-danger text-white' };
  toastEl.className = `toast align-items-center ${colors[type] || ''}`;
  bootstrap.Toast.getOrCreateInstance(toastEl, { delay: 3500 }).show();
}

// ═══ AI Write ════════════════════════════════════════════════════════════════
let aiWriteScope  = 'selection';
let _aiWriteText  = '';   // holds last full-doc result for accept/insert

function setAiScope(scope) {
  aiWriteScope = scope;
  document.querySelectorAll('.ai-scope-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.scope === scope)
  );
}

function setAiInstruction(text) {
  document.getElementById('aiInstruction').value = text;
  document.getElementById('aiInstruction').focus();
}

async function fetchAiModels() {
  try {
    const resp = await fetch('/api/models');
    const data = await resp.json();
    const models = data.models || [];
    const sel = document.getElementById('aiWriteModel');
    const current = sel.value;
    sel.innerHTML = models.length
      ? models.map(m => `<option value="${m.name}">${m.name}</option>`).join('')
      : '<option value="llama3.1:8b">llama3.1:8b</option>';
    if (models.find(m => m.name === current)) sel.value = current;
  } catch { /* silently keep default */ }
}

async function applyAiWrite() {
  const instruction = document.getElementById('aiInstruction').value.trim();
  if (!instruction) { showToast('Enter an instruction first.', 'warning'); return; }

  const model = document.getElementById('aiWriteModel').value;
  const btn   = document.getElementById('aiWriteBtn');

  let text  = '';
  let range = null;

  if (aiWriteScope === 'selection') {
    range = quill.getSelection();
    if (!range || range.length === 0) {
      showToast('Select some text first, or switch to Whole Doc mode.', 'warning');
      return;
    }
    text = quill.getText(range.index, range.length).trim();
  } else {
    text = quill.getText().trim();
  }

  if (!text) { showToast('Nothing to process.', 'warning'); return; }

  setLoading(btn, true, 'Writing…');
  document.getElementById('aiWriteResult').style.display = 'none';

  const customPrompt = `${instruction}\n\nReturn ONLY the result. If the output contains a table, use HTML <table> tags (not markdown pipe syntax). No preamble or explanation:\n\n{text}`;

  try {
    const resp = await fetch('/api/ai/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, operation: 'custom', custom_prompt: customPrompt, model }),
    });
    if (!resp.ok) {
      const err = await resp.json().catch(() => ({}));
      throw new Error(err.detail || `HTTP ${resp.status}`);
    }
    const result = (await resp.json()).result || '';

    if (aiWriteScope === 'selection') {
      quill.deleteText(range.index, range.length);
      quill.clipboard.dangerouslyPasteHTML(range.index, _aiTextToHtml(result));
      showToast('Selection updated.', 'success');
    } else {
      _aiWriteText = result;
      document.getElementById('aiWritePreview').textContent =
        result.slice(0, 600) + (result.length > 600 ? '…' : '');
      document.getElementById('aiWriteResult').style.display = 'block';
    }
  } catch (e) {
    showToast('AI error: ' + e.message, 'danger');
  } finally {
    setLoading(btn, false, '<i class="bi bi-stars me-1"></i>Apply');
  }
}

// Convert inline markdown (bold, italic) inside a text run
function _mdInline(s) {
  return s
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/_(.+?)_/g, '<em>$1</em>');
}

// Parse a group of markdown table lines into an HTML <table>
function _parseMdTable(lines) {
  // Drop separator rows like |---|:---|
  const rows = lines.filter(l => !/^\s*\|[\s\-:|]+\|\s*$/.test(l));
  if (!rows.length) return '';
  const parseRow = l => l.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(c => _mdInline(c.trim()));
  const [head, ...body] = rows;
  const ths = parseRow(head).map(c => `<th>${c}</th>`).join('');
  const trs = body.map(r => `<tr>${parseRow(r).map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`;
}

function _aiTextToHtml(text) {
  // Split line-by-line; blank lines inside a table block are skipped rather
  // than treated as table terminators (tables with blank rows between them are common)
  const rawLines = text.split('\n');
  const segments = [];
  let tableBuf = [];
  let textBuf  = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (line.trimStart().startsWith('|')) {
      if (textBuf.length) { segments.push({ t: 'text', v: textBuf.join('\n') }); textBuf = []; }
      tableBuf.push(line);
    } else if (line.trim() === '' && tableBuf.length) {
      // Blank line while collecting a table — look ahead; if another table row
      // is coming, stay in table mode (skip the blank), otherwise end the table.
      const nextNonBlank = rawLines.slice(i + 1).find(l => l.trim() !== '');
      if (nextNonBlank && nextNonBlank.trimStart().startsWith('|')) {
        // skip blank — don't push it anywhere
      } else {
        segments.push({ t: 'table', v: tableBuf }); tableBuf = [];
        textBuf.push(line);
      }
    } else {
      if (tableBuf.length) { segments.push({ t: 'table', v: tableBuf }); tableBuf = []; }
      textBuf.push(line);
    }
  }
  if (tableBuf.length) segments.push({ t: 'table', v: tableBuf });
  if (textBuf.length)  segments.push({ t: 'text',  v: textBuf.join('\n') });

  return segments.map(seg => {
    if (seg.t === 'table') return _parseMdTable(seg.v);

    // Process text segment — split into blocks on blank lines
    return seg.v.split(/\n\n+/).map(block => {
      block = block.trim();
      if (!block) return '';
      const ls = block.split('\n');
      const m = ls[0].match(/^(#{1,3})\s+(.*)/);
      if (m) return `<h${m[1].length}>${_mdInline(m[2])}</h${m[1].length}>`;
      if (/^[-*]\s/.test(ls[0])) {
        return `<ul>${ls.map(l => `<li>${_mdInline(l.replace(/^[-*]\s+/, ''))}</li>`).join('')}</ul>`;
      }
      if (/^\d+\.\s/.test(ls[0])) {
        return `<ol>${ls.map(l => `<li>${_mdInline(l.replace(/^\d+\.\s+/, ''))}</li>`).join('')}</ol>`;
      }
      return `<p>${ls.map(_mdInline).join('<br>')}</p>`;
    }).join('');
  }).join('');
}

function acceptAiWrite() {
  if (!_aiWriteText) return;
  quill.clipboard.dangerouslyPasteHTML(_aiTextToHtml(_aiWriteText));
  document.getElementById('aiWriteResult').style.display = 'none';
  _aiWriteText = '';
  showToast('Document replaced with AI output.', 'success');
}

function insertAiWrite() {
  if (!_aiWriteText) return;
  const range = quill.getSelection() || { index: quill.getLength() - 1 };
  quill.clipboard.dangerouslyPasteHTML(range.index, _aiTextToHtml(_aiWriteText));
  document.getElementById('aiWriteResult').style.display = 'none';
  _aiWriteText = '';
  showToast('AI text inserted at cursor.', 'success');
}

// ═══ Google Drive ══════════════════════════════════════════════════════════════
function onDriveClientIdInput() {
  // Just keep the button live — actual init happens on Connect click
}

function _initDriveTokenClient(clientId) {
  driveTokenClient = google.accounts.oauth2.initTokenClient({
    client_id: clientId,
    scope: 'https://www.googleapis.com/auth/drive.file',
    callback: (resp) => {
      if (resp.error) {
        showToast('Google Drive auth failed: ' + resp.error, 'danger');
        return;
      }
      driveToken = resp.access_token;
      _updateDriveUI();
      saveToDrive();
    },
  });
}

function initAndConnectDrive() {
  const clientId = document.getElementById('driveClientIdInput').value.trim();
  if (!clientId) { showToast('Paste your Google OAuth Client ID first.', 'warning'); return; }

  if (!window.google?.accounts?.oauth2) {
    showToast('Google API still loading — try again in a moment.', 'warning');
    return;
  }

  driveClientId = clientId;
  localStorage.setItem('docstyle_drive_client_id', clientId);
  _initDriveTokenClient(clientId);
  driveTokenClient.requestAccessToken({ prompt: 'consent' });
}

async function saveToDrive() {
  if (!driveToken || driveSaving) return;
  driveSaving = true;
  _setDriveBadge('Saving…', 'warning');

  try {
    const pc         = document.getElementById('pageContainer');
    const sizeClass  = [...pc.classList].find(c => c.startsWith('size-'))   || '';
    const marginClass= [...pc.classList].find(c => c.startsWith('margin-')) || '';
    const borderClass= [...pc.classList].find(c => c.startsWith('border-')) || '';
    const themeCSS   = document.getElementById('docThemeStyle')?.textContent || '';
    const pageBg     = pc.style.backgroundColor || '#ffffff';
    const wmHTML     = document.getElementById('watermarkOverlay').innerHTML;
    const bgOpacity  = pageBgImageData
      ? (parseInt(document.getElementById('bgOverlayOpacity')?.value || 70) / 100)
      : null;
    const html  = buildExportHTML(quill.root.innerHTML, wmHTML, sizeClass, marginClass, borderClass, themeCSS, pageBg, pageBgImageData, bgOpacity);
    const title = _docTitle();

    if (driveFileId) {
      await _driveUpdate(driveFileId, title, html);
    } else {
      driveFileId = await _driveCreate(title, html);
      localStorage.setItem('docstyle_drive_file_id', driveFileId);
    }
    _setDriveBadge('Saved ✓', 'success');
    setTimeout(_updateDriveUI, 2000);
  } catch (e) {
    if (String(e).includes('401')) {
      driveToken = null;
      _updateDriveUI();
      showToast('Drive session expired — reconnect to continue syncing.', 'warning');
    } else {
      showToast('Drive save failed: ' + e.message, 'danger');
      _setDriveBadge('Error', 'danger');
    }
  } finally {
    driveSaving = false;
  }
}

async function _driveCreate(title, html) {
  const boundary = 'ds_' + Date.now();
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify({ name: title + '.html', mimeType: 'text/html' }),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    '',
    html,
    `--${boundary}--`,
  ].join('\r\n');

  const resp = await fetch(
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',
    {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${driveToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (resp.status === 401) throw new Error('401');
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return (await resp.json()).id;
}

async function _driveUpdate(fileId, title, html) {
  const boundary = 'ds_' + Date.now();
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify({ name: title + '.html' }),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    '',
    html,
    `--${boundary}--`,
  ].join('\r\n');

  const resp = await fetch(
    `https://www.googleapis.com/upload/drive/v3/files/${fileId}?uploadType=multipart`,
    {
      method: 'PATCH',
      headers: {
        'Authorization': `Bearer ${driveToken}`,
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    }
  );
  if (resp.status === 401) throw new Error('401');
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
}

function disconnectGoogleDrive() {
  driveToken = null;
  _updateDriveUI();
  showToast('Disconnected from Google Drive. Client ID remembered.', 'info');
}

function forgetDriveFile() {
  driveFileId = null;
  localStorage.removeItem('docstyle_drive_file_id');
  showToast('Next save will create a new Drive file.', 'info');
}

function _docTitle() {
  const h1 = quill?.root?.querySelector('h1');
  return (h1?.textContent?.trim() || 'DocStyle Document').slice(0, 80);
}

function _setDriveBadge(text, color) {
  const badge = document.getElementById('driveBadge');
  if (badge) { badge.textContent = text; badge.style.color = color === 'success' ? '#6bff9e' : color === 'warning' ? '#ffc107' : '#ff6b6b'; }
  const statusBadge = document.getElementById('driveStatusBadge');
  if (statusBadge) { statusBadge.textContent = text; statusBadge.className = `badge bg-${color}`; statusBadge.style.fontSize = '10px'; statusBadge.style.padding = '4px 6px'; }
}

function _updateDriveUI() {
  const connected = !!driveToken;
  document.getElementById('driveSaveBtn').style.display  = connected ? '' : 'none';
  document.getElementById('driveConnectedUI').style.display    = connected ? '' : 'none';
  document.getElementById('driveDisconnectedUI').style.display = connected ? 'none' : '';
  if (connected) {
    _setDriveBadge('Drive', 'success');
  }
}
