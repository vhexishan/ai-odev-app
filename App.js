// ============================================================
//  App.js — ARŞİVİM / Kişisel Kültür Arşivi (Expo Go)
//  Bağımlılıklar: react-native, @react-native-async-storage/async-storage,
//  react-native-svg, expo-haptics, react-native-webview (uygulama içi fragman)
//  Kurulum: npx expo install react-native-webview
//
//  NOTLAR
//  - TMDB_API_KEY: TMDB v3 API anahtarı ya da v4 "okuma erişim token'ı" (uzun JWT).
//  - DEPO_ANAHTARI: Kayıtlar AsyncStorage'da bu anahtar altında, düz JSON dizi
//    olarak saklanır. Kayıt şeması: { id, tur, ad, yil, durum, gorselUrl, aciklama,
//    puan, trailerKey, eklenmeTarihi, tmdbId?, tmdbTur?, platformlar?, izleLink?,
//    platformTarihi? } — Electron sürümünün yedek (.json) dosyaları da içe aktarılabilir.
//  - Electron'a özel kısımların mobil karşılıkları: pencere butonları yok;
//    fragman YouTube uygulamasında açılır; yedek dışa aktarma paylaşım menüsüyle,
//    içe aktarma ise JSON yapıştırarak yapılır.
// ============================================================
import React, { useState, useEffect, useRef, useMemo, useCallback, forwardRef } from 'react';
import {
  View, Text, TextInput, Pressable, ScrollView, Image, Modal, Animated, Easing,
  StyleSheet, Platform, StatusBar, SafeAreaView, Linking, Share, Alert,
  KeyboardAvoidingView, useWindowDimensions,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Svg, { Path, Rect, Polyline, Polygon, Circle, Line, G, Defs, Pattern } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { WebView } from 'react-native-webview';

// ---------- Ayarlar ----------
const TMDB_API_KEY = 'c8d466170e62f658b15aafba564fd6b7'; // <-- TMDB anahtarını buraya yaz
const DEPO_ANAHTARI = '@arsivim:kayitlar';

const TMDB = 'https://api.themoviedb.org/3';
const TMDB_GORSEL = 'https://image.tmdb.org/t/p/w500';
const GBOOKS = 'https://www.googleapis.com/books/v1/volumes';
// YouTube gömülü oynatıcısı bir kaynak (Referer) ister; yoksa "Hata 153" verebilir
const FRAGMAN_KAYNAK = 'https://arsivim.app';

// ---------- Neobrutalist renk paleti ----------
const R = {
  sari: '#FFE600', pembe: '#FF5CAA', cam: '#00E5FF', mor: '#A78BFA', krem: '#FFFDF5', yesil: '#39FF14',
  siyah: '#000000', beyaz: '#FFFFFF', turuncu: '#FF8A00', mavi: '#3DA5FF', tamam: '#7CFF6B', hata: '#FF4D4D',
};

const TURLER = ['Film', 'Dizi', 'Kitap'];
const DURUMLAR = ['Planlandı', 'Devam Ediyor', 'Yarım Bırakıldı', 'Tamamlandı'];

const TUR_BILGI = {
  Film: { ikon: 'film', bg: R.pembe },
  Dizi: { ikon: 'tv', bg: R.cam },
  Kitap: { ikon: 'kitap', bg: R.mor },
};
const DURUM_RENK = {
  'Planlandı': R.beyaz,
  'Devam Ediyor': R.sari,
  'Yarım Bırakıldı': R.pembe,
  'Tamamlandı': R.tamam,
};

// ---------- "Nereden izlenir?" ayarları ----------
const GOSTERILEN_PLATFORM = 4;
const PLATFORM_YENILEME_MS = 3 * 24 * 60 * 60 * 1000;
const PLATFORM_RENKLERI = [
  { desen: /netflix/i, bg: '#E50914', yazi: '#FFFFFF' },
  { desen: /prime|amazon/i, bg: '#00A8E1', yazi: '#000000' },
  { desen: /disney/i, bg: '#113CCF', yazi: '#FFFFFF' },
  { desen: /hbo|max|blu/i, bg: '#7B2CFF', yazi: '#FFFFFF' },
  { desen: /apple/i, bg: '#FFFFFF', yazi: '#000000' },
];
const CANLI_RENKLER = [R.sari, R.pembe, R.cam, R.mor, R.yesil];
function platformRengi(p) {
  const b = PLATFORM_RENKLERI.find((x) => x.desen.test(p.ad));
  return b ? { bg: b.bg, yazi: b.yazi } : { bg: CANLI_RENKLER[Math.abs(Number(p.id) || 0) % CANLI_RENKLER.length], yazi: '#000000' };
}
const PLATFORM_ARAMA = [
  { desen: /netflix/i, url: (q) => `https://www.netflix.com/search?q=${q}` },
  { desen: /prime|amazon/i, url: (q) => `https://www.primevideo.com/search?phrase=${q}` },
  { desen: /disney/i, url: (q) => `https://www.disneyplus.com/search?q=${q}` },
  { desen: /apple/i, url: (q) => `https://tv.apple.com/search?term=${q}` },
];

const MARQUEE_METNI = ['+++ KİŞİSEL KÜLTÜR ARŞİVİ +++', 'SİNEMA +++', 'EDEBİYAT +++', 'DİZİ +++', 'ARŞİVİM +++'];

const TOAST_TURLERI = {
  success: { bg: R.tamam, ikon: 'tik' },
  error: { bg: R.hata, ikon: 'yasak' },
  warning: { bg: R.sari, ikon: 'uyari' },
};
const TOAST_SURESI_MS = 3000;
const MAX_TOAST = 4;

const DURUM_FILTRE_SECENEK = [
  { deger: '', yazi: 'Tümü' },
  { deger: 'Tamamlandı', yazi: 'İzlendi/Okundu' },
  { deger: 'Planlandı', yazi: 'Planlandı' },
  { deger: 'Yarım Bırakıldı', yazi: 'Yarım Bırakıldı' },
  { deger: 'Devam Ediyor', yazi: 'Devam Ediyor' },
];
const SIRALAMA_SECENEK = [
  { deger: 'tarih', yazi: 'Eklenme Tarihi (Yeni-Eski)' },
  { deger: 'yil', yazi: 'Yıla Göre (Yeni-Eski)' },
  { deger: 'puan', yazi: 'Puan (Yüksek-Düşük)' },
  { deger: 'alfabetik', yazi: 'Alfabetik (A-Z)' },
];
const DURUM_SECENEK = DURUMLAR.map((d) => ({ deger: d, yazi: d }));

const NAV = [
  { view: 'arsiv', ikon: 'arsiv', yazi: 'Arşiv', renk: R.cam },
  { view: 'ekle', ikon: 'ekle', yazi: 'Ekle', renk: R.pembe, kalin: true },
  { view: 'istatistik', ikon: 'istatistik', yazi: 'İstatistik', renk: R.mor },
];

// ---------- Yardımcılar ----------
const bekle = (ms) => new Promise((tamam) => setTimeout(tamam, ms));
const trKucuk = (s) => String(s).replace(/İ/g, 'i').replace(/I/g, 'ı').toLowerCase();
const yeniId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const kisalt = (s, n = 1000) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const HTTP_URL = /^https?:\/\//i;
const TRAILER_DESEN = /^[A-Za-z0-9_-]{6,20}$/;

/** Buton dokunuşlarında hafif titreşim (ses efekti yerine) */
function titres() {
  try { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}); } catch (_) {}
}

// ============================================================
//  VERİ KATMANI (AsyncStorage) — Electron ana sürecinin karşılığı
//  Her fonksiyon { ok, data } ya da { ok:false, error } döndürür.
// ============================================================
let kuyruk = Promise.resolve();
/** Yazma işlemleri sırayla çalışsın (arka plan yenilemesi ile çakışmasın) */
function sirali(is) {
  const p = kuyruk.then(is);
  kuyruk = p.catch(() => {});
  return p;
}

async function depoOku() {
  const ham = await AsyncStorage.getItem(DEPO_ANAHTARI);
  if (!ham) return [];
  try {
    const v = JSON.parse(ham);
    if (Array.isArray(v)) return v;
    if (v && Array.isArray(v.kayitlar)) return v.kayitlar;
    return [];
  } catch (_) {
    return [];
  }
}
async function depoYaz(liste) {
  await AsyncStorage.setItem(DEPO_ANAHTARI, JSON.stringify(liste));
}
function kayitYamala(id, yama) {
  return sirali(async () => {
    const liste = await depoOku();
    const i = liste.findIndex((k) => k.id === id);
    if (i !== -1) {
      liste[i] = { ...liste[i], ...yama };
      await depoYaz(liste);
    }
  });
}

/** Asıl doğrulama (arayüzdeki kontrol yalnızca hızlı geri bildirimdir) */
function alanlariDogrula(v) {
  if (!TURLER.includes(v.tur)) throw new Error('Geçersiz tür.');
  const ad = typeof v.ad === 'string' ? v.ad.trim() : '';
  if (!ad) throw new Error('Ad boş bırakılamaz.');
  if (ad.length > 100) throw new Error('Ad en fazla 100 karakter olabilir.');
  const yil = Number(v.yil);
  if (!Number.isInteger(yil) || yil < -5000 || yil > new Date().getFullYear() + 10) throw new Error('Yıl geçerli bir sayı olmalı.');
  if (!DURUMLAR.includes(v.durum)) throw new Error('Geçersiz durum.');
  const puan = v.puan == null || v.puan === '' ? 0 : Number(v.puan);
  if (!Number.isInteger(puan) || puan < 0 || puan > 5) throw new Error('Puan 0 ile 5 arasında olmalı.');
  const gorselUrl = typeof v.gorselUrl === 'string' ? v.gorselUrl.trim() : '';
  if (gorselUrl.length > 1000) throw new Error('Görsel URL çok uzun.');
  if (gorselUrl && !HTTP_URL.test(gorselUrl)) throw new Error('Görsel URL http:// veya https:// ile başlamalı.');
  const aciklama = typeof v.aciklama === 'string' ? v.aciklama.trim() : '';
  if (aciklama.length > 1000) throw new Error('Açıklama en fazla 1000 karakter olabilir.');
  return { tur: v.tur, ad, yil, durum: v.durum, puan, gorselUrl, aciklama };
}
const trailerTemizle = (t) => (typeof t === 'string' && TRAILER_DESEN.test(t) ? t : '');

function platformAlanlari(v) {
  const tmdbId = Number(v.tmdbId);
  if (!Number.isInteger(tmdbId) || tmdbId <= 0) return {};
  const platformlar = (Array.isArray(v.platformlar) ? v.platformlar : [])
    .filter((p) => p && typeof p.ad === 'string' && p.ad.trim())
    .slice(0, 40)
    .map((p) => ({ ...p, id: Number(p.id) || 0, ad: p.ad.trim().slice(0, 60) }));
  return {
    tmdbId,
    tmdbTur: v.tmdbTur === 'tv' ? 'tv' : 'movie',
    platformlar,
    izleLink: typeof v.izleLink === 'string' && HTTP_URL.test(v.izleLink) ? v.izleLink : '',
    platformTarihi: Number(v.platformTarihi) || 0,
  };
}

/** Yedekten gelen tek kaydı doğrular; bilinmeyen alanlar korunur */
function kayitNormalize(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw new Error('Geçersiz kayıt.');
  const v = alanlariDogrula(r);
  let id = r.id;
  const idGecerli = (typeof id === 'string' && id.trim() !== '') || (typeof id === 'number' && Number.isFinite(id));
  if (!idGecerli) id = yeniId();
  const kayit = {
    ...r, id, ...v,
    trailerKey: trailerTemizle(r.trailerKey),
    eklenmeTarihi: Number(r.eklenmeTarihi) || Date.now(),
    ...platformAlanlari(r),
  };
  return kayit;
}

// ---------- HTTP ----------
const sorgu = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

async function getJson(url, basliklar = {}) {
  const ctrl = new AbortController();
  const zaman = setTimeout(() => ctrl.abort(), 12000);
  let yanit;
  try {
    yanit = await fetch(url, { headers: { Accept: 'application/json', ...basliklar }, signal: ctrl.signal });
  } catch (_) {
    throw new Error('İnternet bağlantısı yok ya da sunucuya ulaşılamadı.');
  } finally {
    clearTimeout(zaman);
  }
  if (yanit.status === 401) throw new Error('TMDB API anahtarı geçersiz.');
  if (yanit.status === 429) throw new Error('Çok fazla istek yapıldı, biraz sonra tekrar dene.');
  if (!yanit.ok) throw new Error(`Sunucu hatası (${yanit.status}).`);
  return yanit.json();
}

async function tmdb(yol, params = {}) {
  const anahtar = TMDB_API_KEY.trim();
  if (!anahtar) throw new Error('TMDB API anahtarı tanımlı değil (App.js içindeki TMDB_API_KEY).');
  const bearer = anahtar.length > 40; // v4 okuma token'ı (JWT)
  const q = sorgu(bearer ? params : { ...params, api_key: anahtar });
  return getJson(`${TMDB}${yol}?${q}`, bearer ? { Authorization: `Bearer ${anahtar}` } : {});
}

function fragmanSec(videos) {
  const yt = ((videos && videos.results) || []).filter((v) => v.site === 'YouTube' && TRAILER_DESEN.test(v.key || ''));
  const sira = [
    (v) => v.type === 'Trailer' && v.iso_639_1 === 'tr',
    (v) => v.type === 'Trailer' && v.official,
    (v) => v.type === 'Trailer',
    (v) => v.type === 'Teaser',
    () => true,
  ];
  for (const f of sira) {
    const b = yt.find(f);
    if (b) return b.key;
  }
  return '';
}

function platformlarCikar(wp) {
  const tr = wp && wp.results && wp.results.TR;
  if (!tr) return { platformlar: [], izleLink: '' };
  const gorulen = new Set();
  const platformlar = [];
  [...(tr.flatrate || [])]
    .sort((a, b) => (a.display_priority ?? 99) - (b.display_priority ?? 99))
    .forEach((p) => {
      if (gorulen.has(p.provider_id)) return;
      gorulen.add(p.provider_id);
      platformlar.push({ id: p.provider_id, ad: p.provider_name });
    });
  return { platformlar, izleLink: tr.link || '' };
}

async function tmdbAra(tur, baslik) {
  const ilk = tur === 'Dizi' ? 'tv' : 'movie';
  let tip = ilk;
  let r = await tmdb(`/search/${tip}`, { query: baslik, language: 'tr-TR', include_adult: 'false' });
  let bulunan = r.results && r.results[0];
  if (!bulunan) {
    // Aranan türde yoksa diğer türe bak (ör. film yerine dizi)
    tip = ilk === 'movie' ? 'tv' : 'movie';
    r = await tmdb(`/search/${tip}`, { query: baslik, language: 'tr-TR', include_adult: 'false' });
    bulunan = r.results && r.results[0];
  }
  if (!bulunan) throw new Error(`"${baslik}" bulunamadı.`);

  const d = await tmdb(`/${tip}/${bulunan.id}`, {
    language: 'tr-TR',
    append_to_response: 'videos,watch/providers',
    include_video_language: 'tr,en,null',
  });
  const tarih = d.release_date || d.first_air_date || '';
  const yil = parseInt(tarih.slice(0, 4), 10);
  const ozet = (d.overview || '').trim();
  const { platformlar, izleLink } = platformlarCikar(d['watch/providers']);
  return {
    tur: tip === 'tv' ? 'Dizi' : 'Film',
    ad: d.title || d.name || baslik,
    yil: Number.isInteger(yil) ? yil : null,
    gorselUrl: d.poster_path ? `${TMDB_GORSEL}${d.poster_path}` : '',
    aciklama: ozet ? kisalt(ozet) : 'Türkçe açıklama bulunamadı.',
    aciklamaVar: Boolean(ozet),
    trailerKey: fragmanSec(d.videos),
    tmdbId: d.id,
    tmdbTur: tip,
    platformlar,
    izleLink,
    platformTarihi: Date.now(),
  };
}

const htmlTemizle = (s) =>
  s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim();

async function kitapAra(baslik) {
  const dene = async (q, ek) =>
    (await getJson(`${GBOOKS}?${sorgu({ q, maxResults: 5, printType: 'books', ...ek })}`)).items || [];
  let items = await dene(`intitle:${baslik}`, { langRestrict: 'tr' });
  if (!items.length) items = await dene(baslik, { langRestrict: 'tr' });
  if (!items.length) items = await dene(baslik, {});
  if (!items.length) throw new Error(`"${baslik}" bulunamadı.`);
  const vi = items[0].volumeInfo || {};
  const yil = parseInt(String(vi.publishedDate || '').slice(0, 4), 10);
  const linkler = vi.imageLinks || {};
  const gorsel = (linkler.thumbnail || linkler.smallThumbnail || '').replace(/^http:\/\//i, 'https://');
  const ozet = htmlTemizle(vi.description || '');
  return {
    tur: 'Kitap',
    ad: vi.title || baslik,
    yil: Number.isInteger(yil) ? yil : null,
    gorselUrl: gorsel,
    aciklama: ozet ? kisalt(ozet) : 'Türkçe açıklama bulunamadı.',
    aciklamaVar: Boolean(ozet),
    trailerKey: '',
    platformlar: [],
  };
}

const sar = (fn) => async (...args) => {
  try {
    return { ok: true, data: await fn(...args) };
  } catch (e) {
    return { ok: false, error: (e && e.message) || 'Beklenmeyen bir hata oluştu.' };
  }
};

const api = {
  listele: sar(() => depoOku()),

  ekle: sar((veri) => sirali(async () => {
    const v = alanlariDogrula(veri);
    const liste = await depoOku();
    const kayit = {
      id: yeniId(), ...v,
      trailerKey: trailerTemizle(veri.trailerKey),
      eklenmeTarihi: Date.now(),
      ...platformAlanlari(veri),
    };
    liste.push(kayit);
    await depoYaz(liste);
    return kayit;
  })),

  guncelle: sar(({ id, ...veri }) => sirali(async () => {
    const liste = await depoOku();
    const i = liste.findIndex((k) => k.id === id);
    if (i === -1) throw new Error('Kayıt bulunamadı.');
    const v = alanlariDogrula(veri);
    const yeni = { ...liste[i], ...v };
    // Düzenleme formu fragman göndermez: mevcut fragman korunur
    if (veri.trailerKey !== undefined) yeni.trailerKey = trailerTemizle(veri.trailerKey);
    liste[i] = yeni;
    await depoYaz(liste);
    return yeni;
  })),

  sil: sar((id) => sirali(async () => {
    const liste = await depoOku();
    const kalan = liste.filter((k) => k.id !== id);
    if (kalan.length === liste.length) throw new Error('Kayıt bulunamadı.');
    await depoYaz(kalan);
    return { id };
  })),

  ara: sar(async ({ tur, baslik }) => {
    const b = String(baslik || '').trim();
    if (!b) throw new Error('Önce bir başlık yaz.');
    return tur === 'Kitap' ? kitapAra(b) : tmdbAra(tur, b);
  }),

  platformYenile: sar(async (id) => {
    const k = (await depoOku()).find((x) => x.id === id);
    if (!k || k.tur === 'Kitap') return { id, atlandi: true };
    const tip = k.tmdbTur === 'tv' || k.tmdbTur === 'movie' ? k.tmdbTur : k.tur === 'Dizi' ? 'tv' : 'movie';
    let tmdbId = Number(k.tmdbId);
    if (!Number.isInteger(tmdbId) || tmdbId <= 0) {
      const yilAlani = tip === 'tv' ? 'first_air_date_year' : 'primary_release_year';
      const r = await tmdb(`/search/${tip}`, {
        query: k.ad, language: 'tr-TR', [yilAlani]: Number.isInteger(k.yil) ? k.yil : undefined,
      });
      tmdbId = r.results && r.results[0] && r.results[0].id;
      if (!tmdbId) {
        await kayitYamala(id, { platformTarihi: Date.now() });
        return { id, atlandi: true };
      }
    }
    const wp = await tmdb(`/${tip}/${tmdbId}/watch/providers`);
    const yama = { tmdbId, tmdbTur: tip, ...platformlarCikar(wp), platformTarihi: Date.now() };
    await kayitYamala(id, yama);
    return { id, ...yama };
  }),

  platformAc: sar(async ({ id, platformId }) => {
    const k = (await depoOku()).find((x) => x.id === id);
    if (!k) throw new Error('Kayıt bulunamadı.');
    let url = k.izleLink || '';
    if (platformId) {
      const p = (k.platformlar || []).find((x) => x.id === platformId);
      const a = p && PLATFORM_ARAMA.find((x) => x.desen.test(p.ad));
      if (a) url = a.url(encodeURIComponent(k.ad));
    }
    if (!HTTP_URL.test(url)) throw new Error('Bu kayıt için izleme bağlantısı bulunamadı.');
    await Linking.openURL(url);
    return true;
  }),

  youtubeAc: sar(async (key) => {
    if (!TRAILER_DESEN.test(String(key))) throw new Error('Geçersiz fragman kodu.');
    await Linking.openURL(`https://www.youtube.com/watch?v=${key}`);
    return true;
  }),

  exportData: sar(async () => {
    const kayitlar = await depoOku();
    const icerik = JSON.stringify({ uygulama: 'Arşivim', surum: 1, tarih: new Date().toISOString(), kayitlar }, null, 2);
    const r = await Share.share({ title: 'Arşivim yedeği', message: icerik });
    if (r.action === Share.dismissedAction) return { iptal: true };
    return { adet: kayitlar.length };
  }),

  yedekCoz: sar(async (metin) => {
    let ham;
    try {
      ham = JSON.parse(String(metin || '').trim());
    } catch (_) {
      throw new Error('Yedek okunamadı: geçerli bir JSON değil.');
    }
    const liste = Array.isArray(ham) ? ham : ham && Array.isArray(ham.kayitlar) ? ham.kayitlar : null;
    if (!liste) throw new Error('Geçersiz yedek dosyası: kayıt listesi bulunamadı.');
    const kayitlar = [];
    const idler = new Set();
    let atlanan = 0;
    for (const r of liste) {
      try {
        const k = kayitNormalize(r);
        if (idler.has(k.id)) k.id = yeniId();
        idler.add(k.id);
        kayitlar.push(k);
      } catch (_) {
        atlanan++;
      }
    }
    if (!kayitlar.length) throw new Error('Yedekte geçerli kayıt bulunamadı.');
    return { kayitlar, atlanan };
  }),

  importData: sar((kayitlar) => sirali(async () => {
    await depoYaz(kayitlar);
    return { kayitlar, adet: kayitlar.length };
  })),
};

// ============================================================
//  SVG İKONLAR (index.html sprite'ının birebir karşılığı)
// ============================================================
const IKONLAR = {
  film: (<><Rect x="3" y="3" width="18" height="18" rx="2" /><Path d="M7 3v18M17 3v18M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4" /></>),
  tv: (<><Rect x="2" y="7" width="20" height="15" rx="2" /><Polyline points="17 2 12 7 7 2" /></>),
  kitap: (<><Path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><Path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" /></>),
  arsiv: (<><Rect x="2" y="3" width="20" height="5" rx="1" /><Path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8" /><Path d="M10 12h4" /></>),
  ekle: (<Path d="M12 5v14M5 12h14" />),
  istatistik: (<><Path d="M3 3v18h18" /><Path d="M18 17V9" /><Path d="M13 17V5" /><Path d="M8 17v-3" /></>),
  duzenle: (<><Path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" /><Path d="m15 5 4 4" /></>),
  sil: (<><Path d="M3 6h18" /><Path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6" /><Path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><Path d="M10 11v6M14 11v6" /></>),
  oynat: (<Polygon points="6 3 20 12 6 21 6 3" />),
  kapat: (<Path d="M18 6 6 18M6 6l12 12" />),
  indir: (<><Path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><Polyline points="7 10 12 15 17 10" /><Line x1="12" y1="15" x2="12" y2="3" /></>),
  yukle: (<><Path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><Polyline points="17 8 12 3 7 8" /><Line x1="12" y1="3" x2="12" y2="15" /></>),
  kure: (<><Circle cx="12" cy="12" r="10" /><Path d="M2 12h20" /><Path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" /></>),
  yukleniyor: (<Path d="M21 12a9 9 0 1 1-6.219-8.56" />),
  disari: (<><Path d="M15 3h6v6" /><Path d="M10 14 21 3" /><Path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" /></>),
  yildiz: (<Polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />),
  tik: (<><Circle cx="12" cy="12" r="10" /><Path d="m9 12 2 2 4-4" /></>),
  yasak: (<><Circle cx="12" cy="12" r="10" /><Path d="m4.9 4.9 14.2 14.2" /></>),
  bos: (<><Polyline points="22 12 16 12 14 15 10 15 8 12 2 12" /><Path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" /></>),
  'ara-yok': (<><Circle cx="11" cy="11" r="8" /><Path d="m21 21-4.3-4.3" /><Path d="m8.5 8.5 5 5M13.5 8.5l-5 5" /></>),
  uyari: (<><Path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" /><Path d="M12 9v4" /><Path d="M12 17h.01" /></>),
  dongu: (<><Path d="M21 12a9 9 0 1 1-2.64-6.36" /><Path d="M21 3v6h-6" /></>),
  kucult: (<Path d="M5 18h14" />),
  buyut: (<Rect x="5" y="5" width="14" height="14" rx="1" />),
  geri: (<><Rect x="8" y="8" width="12" height="12" rx="1" /><Path d="M16 8V5H4v12h4" /></>),
};

/** ikon('film', ...) karşılığı: stroke 2.5 (kalın: 3), currentColor = renk */
function Ikon({ ad, boyut = 20, renk = R.siyah, kalin = false, dolu = false, dolgu, style }) {
  return (
    <Svg width={boyut} height={boyut} viewBox="0 0 24 24" style={style}>
      <G
        fill={dolgu || (dolu ? renk : 'none')}
        stroke={renk}
        strokeWidth={kalin ? 3 : 2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {IKONLAR[ad]}
      </G>
    </Svg>
  );
}

function DonenIkon(props) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const l = Animated.loop(Animated.timing(a, { toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true }));
    l.start();
    return () => l.stop();
  }, [a]);
  const rotate = a.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  return <Animated.View style={{ transform: [{ rotate }] }}><Ikon {...props} /></Animated.View>;
}

// ============================================================
//  TEMEL BİLEŞENLER (sert ofset gölgeli kutular / butonlar)
// ============================================================
function T({ style, ...p }) {
  return <Text {...p} style={[st.t, style]} />;
}

/** Statik "brutal" kutu: kalın kenarlık + sert ofset gölge */
function Kutu({ off = 8, golge = R.siyah, bg = R.krem, kenarK = 4, style, icStyle, children }) {
  return (
    <View style={[{ marginRight: off, marginBottom: off }, style]}>
      {off > 0 && (
        <View pointerEvents="none" style={[st.golge, { top: off, left: off, right: -off, bottom: -off, backgroundColor: golge }]} />
      )}
      <View style={[{ backgroundColor: bg, borderWidth: kenarK, borderColor: R.siyah }, icStyle]}>{children}</View>
    </View>
  );
}

/** .brutal-btn: basılınca gölge kadar kayar, gölge kaybolur */
function BrutalBtn({
  onPress, bg = R.beyaz, bgAnim, off = 6, golge = R.siyah, kenar = R.siyah, kenarK = 4,
  aktifOfset = 0, disabled = false, style, icStyle, children, accessibilityLabel,
}) {
  return (
    <Pressable
      onPress={() => {
        if (disabled) return;
        titres();
        if (onPress) onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      style={[{ marginRight: off, marginBottom: off, opacity: disabled ? 0.6 : 1 }, style]}
    >
      {({ pressed }) => {
        const k = pressed ? off : aktifOfset;
        return (
          <>
            {off > 0 && (
              <View pointerEvents="none" style={[st.golge, { top: off, left: off, right: -off, bottom: -off, backgroundColor: golge }]} />
            )}
            <Animated.View
              style={[
                st.btnIc,
                { backgroundColor: bgAnim || bg, borderColor: kenar, borderWidth: kenarK, transform: [{ translateX: k }, { translateY: k }] },
                icStyle,
              ]}
            >
              {children}
            </Animated.View>
          </>
        );
      }}
    </Pressable>
  );
}

/** .brutal-input: odakta sarı + kalkar, hatada pembe + sarsılır */
const BrutalInput = forwardRef(function BrutalInput(
  { hatali, titret, style, inputStyle, multiline, onFocus, onBlur, ...rest },
  ref
) {
  const [odak, setOdak] = useState(false);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!titret) return;
    x.setValue(0);
    Animated.sequence([
      Animated.timing(x, { toValue: -6, duration: 88, useNativeDriver: true }),
      Animated.timing(x, { toValue: 6, duration: 175, useNativeDriver: true }),
      Animated.timing(x, { toValue: 0, duration: 87, useNativeDriver: true }),
    ]).start();
  }, [titret, x]);
  const bg = hatali ? R.pembe : odak ? R.sari : R.beyaz;
  const k = odak ? -2 : 0;
  const g = odak ? 6 : 5;
  return (
    <Animated.View style={[{ marginRight: 5, marginBottom: 5, transform: [{ translateX: x }] }, style]}>
      <View pointerEvents="none" style={[st.golge, { top: g, left: g, right: -g, bottom: -g, backgroundColor: R.siyah }]} />
      <TextInput
        ref={ref}
        {...rest}
        multiline={multiline}
        placeholderTextColor="rgba(0,0,0,0.45)"
        onFocus={(e) => { setOdak(true); if (onFocus) onFocus(e); }}
        onBlur={(e) => { setOdak(false); if (onBlur) onBlur(e); }}
        style={[st.input, { backgroundColor: bg, transform: [{ translateX: k }, { translateY: k }] }, multiline && st.inputCok, inputStyle]}
      />
    </Animated.View>
  );
});

/** <select> karşılığı: brutal kutu + seçenek listesi */
function Secici({ deger, secenekler, degistir, bg = R.beyaz, style, etiket }) {
  const [acik, setAcik] = useState(false);
  const secili = secenekler.find((s) => s.deger === deger) || secenekler[0];
  return (
    <>
      <BrutalBtn off={5} bg={bg} onPress={() => setAcik(true)} style={style} icStyle={st.seciciIc} accessibilityLabel={etiket}>
        <T style={st.seciciYazi} numberOfLines={1}>{secili.yazi}</T>
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Path d="m6 9 6 6 6-6" fill="none" stroke={R.siyah} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </BrutalBtn>
      <Modal visible={acik} transparent animationType="fade" onRequestClose={() => setAcik(false)} statusBarTranslucent>
        <View style={st.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setAcik(false)} />
          <AnimKutu style={{ width: '100%', maxWidth: 400 }}>
            <Kutu off={10} bg={R.krem}>
              {etiket ? (
                <View style={[st.modalUst, { backgroundColor: bg === R.beyaz ? R.sari : bg }]}>
                  <T style={[st.modalBaslik, { fontSize: 20 }]}>{etiket}</T>
                </View>
              ) : null}
              {secenekler.map((s, i) => {
                const aktif = s.deger === secili.deger;
                return (
                  <Pressable
                    key={`${s.deger}-${i}`}
                    onPress={() => { titres(); setAcik(false); degistir(s.deger); }}
                    style={({ pressed }) => [
                      st.seciciSecenek,
                      i === secenekler.length - 1 && { borderBottomWidth: 0 },
                      { backgroundColor: aktif ? R.sari : pressed ? R.cam : R.krem },
                    ]}
                  >
                    <T style={st.seciciSecenekYazi}>{s.yazi}</T>
                    {aktif && <Ikon ad="tik" boyut={20} kalin />}
                  </Pressable>
                );
              })}
            </Kutu>
          </AnimKutu>
        </View>
      </Modal>
    </>
  );
}

/** Modal kutusu giriş animasyonu (modal-gir) */
function AnimKutu({ children, style }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.spring(a, { toValue: 1, friction: 6, tension: 90, useNativeDriver: true }).start();
  }, [a]);
  return (
    <Animated.View
      style={[
        style,
        {
          opacity: a.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
          transform: [
            { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [30, 0] }) },
            { scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }) },
            { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ['-2deg', '0deg'] }) },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

// ============================================================
//  BİLDİRİM (Toast) SİSTEMİ
// ============================================================
let toastGoster = () => {};
let toastSayac = 0;
function showToast(mesaj, tur = 'success') {
  toastGoster(String(mesaj), tur);
}

function Toast({ t, kaldir }) {
  const ayar = TOAST_TURLERI[t.tur] || TOAST_TURLERI.success;
  const x = useRef(new Animated.Value(420)).current;
  const op = useRef(new Animated.Value(0)).current;
  const sure = useRef(new Animated.Value(1)).current;
  const kapaniyor = useRef(false);

  const kapat = useCallback(() => {
    if (kapaniyor.current) return;
    kapaniyor.current = true;
    Animated.parallel([
      Animated.timing(x, { toValue: 420, duration: 250, easing: Easing.ease, useNativeDriver: true }),
      Animated.timing(op, { toValue: 0, duration: 250, useNativeDriver: true }),
    ]).start(() => kaldir(t.id));
  }, [kaldir, op, t.id, x]);

  useEffect(() => {
    Animated.parallel([
      Animated.spring(x, { toValue: 0, friction: 7, tension: 80, useNativeDriver: true }),
      Animated.timing(op, { toValue: 1, duration: 200, useNativeDriver: true }),
    ]).start();
    Animated.timing(sure, { toValue: 0, duration: TOAST_SURESI_MS, easing: Easing.linear, useNativeDriver: false }).start();
    const z = setTimeout(kapat, TOAST_SURESI_MS);
    return () => clearTimeout(z);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Animated.View style={{ opacity: op, transform: [{ translateX: x }], maxWidth: 390 }}>
      <Pressable onPress={kapat} accessibilityRole={t.tur === 'error' ? 'alert' : 'text'}>
        <Kutu off={6} bg={ayar.bg} icStyle={st.toastIc}>
          <Ikon ad={ayar.ikon} boyut={22} kalin />
          <T style={st.toastYazi}>{t.mesaj}</T>
          <Animated.View
            style={[st.toastCubuk, { width: sure.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]}
          />
        </Kutu>
      </Pressable>
    </Animated.View>
  );
}

function ToastAlani({ toastlar, kaldir, alt }) {
  return (
    <View pointerEvents="box-none" style={[st.toastAlani, { bottom: alt }]}>
      {toastlar.map((t) => <Toast key={t.id} t={t} kaldir={kaldir} />)}
    </View>
  );
}

// ============================================================
//  YILDIZ (PUAN) SEÇİCİ / TÜR SEÇİCİ
// ============================================================
function YildizSecici({ deger, degistir }) {
  return (
    <View style={st.yildizSecSatir}>
      {[1, 2, 3, 4, 5].map((i) => {
        const acik = i <= deger;
        return (
          <BrutalBtn
            key={i}
            off={4}
            bg={acik ? R.sari : R.beyaz}
            style={{ opacity: acik ? 1 : 0.6 }}
            icStyle={st.yildizBtnIc}
            onPress={() => degistir(deger === i ? 0 : i)}
            accessibilityLabel={`${i} puan`}
          >
            <Ikon ad="yildiz" boyut={24} dolu={acik} />
          </BrutalBtn>
        );
      })}
      <T style={st.yildizEtiket}>{deger === 0 ? 'Puansız' : `${deger} / 5`}</T>
    </View>
  );
}

function TurSecici({ deger, degistir }) {
  return (
    <View style={st.turSatir}>
      {TURLER.map((t) => {
        const secili = deger === t;
        return (
          <BrutalBtn
            key={t}
            off={5}
            bg={secili ? TUR_BILGI[t].bg : R.beyaz}
            aktifOfset={secili ? 3 : 0}
            style={{ flex: 1 }}
            icStyle={st.turSecIc}
            onPress={() => degistir(t)}
            accessibilityLabel={t}
          >
            <Ikon ad={TUR_BILGI[t].ikon} boyut={20} />
            <T style={st.btnYazi}>{t}</T>
          </BrutalBtn>
        );
      })}
    </View>
  );
}

// ============================================================
//  ARKA PLAN DESENLERİ
// ============================================================
const NoktaDeseni = React.memo(function NoktaDeseni() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          <Pattern id="nokta" x="0" y="0" width="22" height="22" patternUnits="userSpaceOnUse">
            <Circle cx="11" cy="11" r="2" fill="#000000" fillOpacity={0.133} />
          </Pattern>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#nokta)" />
      </Svg>
    </View>
  );
});

function AfisYedek({ bilgi, yazi }) {
  return (
    <View style={[StyleSheet.absoluteFill, st.afisYedek, { backgroundColor: bilgi.bg }]}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Svg width="100%" height="100%">
          <Defs>
            <Pattern id="cizgi" x="0" y="0" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <Rect x="0" y="0" width="8" height="16" fill="rgba(0,0,0,0.14)" />
            </Pattern>
          </Defs>
          <Rect x="0" y="0" width="100%" height="100%" fill="url(#cizgi)" />
        </Svg>
      </View>
      <Ikon ad={bilgi.ikon} boyut={64} />
      <View style={st.afisYedekEtiket}><T style={st.afisYedekYazi}>{yazi}</T></View>
    </View>
  );
}

// ============================================================
//  KART
// ============================================================
/** Afiş görseli: bulanık arka plan + kırpılmamış afiş; yoksa / yüklenemezse renkli yedek */
function AfisIcerik({ k, bilgi }) {
  const [gorselHata, setGorselHata] = useState(false);
  useEffect(() => { setGorselHata(false); }, [k.gorselUrl]);
  if (!k.gorselUrl || gorselHata) {
    return <AfisYedek bilgi={bilgi} yazi={k.gorselUrl ? 'Görsel yüklenemedi' : 'Görsel yok'} />;
  }
  return (
    <>
      {/* Arka plan: aynı afişin bulanık hali (boşluklar dolsun) */}
      <Image source={{ uri: k.gorselUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={18} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.3)' }]} />
      {/* Ön plan: afişin tamamı, kırpılmadan */}
      <Image
        source={{ uri: k.gorselUrl }}
        style={StyleSheet.absoluteFill}
        resizeMode="contain"
        onError={() => setGorselHata(true)}
        accessibilityLabel={`${k.ad} afişi`}
      />
    </>
  );
}

/** Hızlı durum geçişi: dokununca bir sonraki duruma geçer */
const DURUM_SONRAKI = {
  'Planlandı': 'Devam Ediyor',
  'Devam Ediyor': 'Tamamlandı',
  'Tamamlandı': 'Planlandı',
  'Yarım Bırakıldı': 'Devam Ediyor',
};

/**
 * Durum etiketi: dokun -> sıradaki durum, basılı tut -> tüm durumlar listesi.
 */
function DurumEtiketi({ k, onDurum, buyuk = false }) {
  const [liste, setListe] = useState(false);
  const sonraki = DURUM_SONRAKI[k.durum] || DURUMLAR[0];
  return (
    <>
      <Pressable
        onPress={() => { titres(); onDurum(k, sonraki); }}
        onLongPress={() => { titres(); setListe(true); }}
        delayLongPress={350}
        hitSlop={6}
        accessibilityRole="button"
        accessibilityLabel={`Durum: ${k.durum}. Dokun: ${sonraki}. Basılı tut: tüm durumlar`}
        style={{ marginRight: 3, marginBottom: 3 }}
      >
        {({ pressed }) => (
          <>
            <View pointerEvents="none" style={[st.golge, { top: 3, left: 3, right: -3, bottom: -3, backgroundColor: R.siyah }]} />
            <View
              style={[
                st.durumBtnIc,
                buyuk && { paddingVertical: 6, paddingHorizontal: 12 },
                { backgroundColor: DURUM_RENK[k.durum] || R.beyaz, transform: [{ translateX: pressed ? 3 : 0 }, { translateY: pressed ? 3 : 0 }] },
              ]}
            >
              <T style={[st.etiketYazi, buyuk && { fontSize: 16 }]}>{k.durum}</T>
              <Ikon ad="dongu" boyut={buyuk ? 16 : 14} kalin />
            </View>
          </>
        )}
      </Pressable>
      <Modal visible={liste} transparent animationType="fade" onRequestClose={() => setListe(false)} statusBarTranslucent>
        <View style={st.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setListe(false)} />
          <AnimKutu style={{ width: '100%', maxWidth: 400 }}>
            <Kutu off={10} bg={R.krem}>
              <View style={[st.modalUst, { backgroundColor: R.sari }]}>
                <T style={[st.modalBaslik, { fontSize: 20, flexShrink: 1 }]} numberOfLines={1}>Durum: {k.ad}</T>
              </View>
              {DURUMLAR.map((d, i) => {
                const aktif = d === k.durum;
                return (
                  <Pressable
                    key={d}
                    onPress={() => { titres(); setListe(false); if (!aktif) onDurum(k, d); }}
                    style={({ pressed }) => [
                      st.seciciSecenek,
                      i === DURUMLAR.length - 1 && { borderBottomWidth: 0 },
                      { backgroundColor: aktif ? R.sari : pressed ? R.cam : R.krem },
                    ]}
                  >
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <View style={[st.durumNokta, { backgroundColor: DURUM_RENK[d] }]} />
                      <T style={st.seciciSecenekYazi}>{d === 'Tamamlandı' ? 'Tamamlandı (İzlendi/Okundu)' : d}</T>
                    </View>
                    {aktif && <Ikon ad="tik" boyut={20} kalin />}
                  </Pressable>
                );
              })}
            </Kutu>
          </AnimKutu>
        </View>
      </Modal>
    </>
  );
}

function Kart({ k, satir, onAc, onDurum, onDuzenle, onSil, onSilindi, onFragman, onPlatform }) {
  const bilgi = TUR_BILGI[k.tur] || TUR_BILGI.Film;
  const giris = useRef(new Animated.Value(0)).current;
  const cikis = useRef(new Animated.Value(0)).current;
  const [silMesgul, setSilMesgul] = useState(false);

  useEffect(() => {
    Animated.timing(giris, { toValue: 1, duration: 350, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
  }, [giris]);

  const sil = async () => {
    setSilMesgul(true);
    const ok = await onSil(k.id);
    if (!ok) { setSilMesgul(false); return; }
    Animated.timing(cikis, { toValue: 1, duration: 250, easing: Easing.ease, useNativeDriver: true }).start(() => onSilindi(k.id));
  };

  const puan = Number(k.puan) || 0;
  const liste = Array.isArray(k.platformlar) ? k.platformlar : [];
  const platformVar = k.tur !== 'Kitap' && liste.length > 0;

  const animStil = {
    opacity: Animated.multiply(giris, cikis.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })),
    transform: [
      { translateY: giris.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) },
      { scale: giris.interpolate({ inputRange: [0, 1], outputRange: [0.97, 1] }) },
      { scale: cikis.interpolate({ inputRange: [0, 1], outputRange: [1, 0.85] }) },
      { rotate: cikis.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '4deg'] }) },
    ],
  };

  return (
    <Animated.View style={animStil}>
      <Kutu off={8} bg={R.krem}>
        {/* Kart içeriği: dar kartta afiş ÜSTTE, geniş kartta afiş SOLDA */}
        {/* Karta (afiş + bilgi alanı) dokununca detay ekranı açılır */}
        <Pressable
          onPress={() => { titres(); onAc(k.id); }}
          style={({ pressed }) => ({ flexDirection: satir ? 'row' : 'column', opacity: pressed ? 0.85 : 1 })}
          accessibilityRole="button"
          accessibilityLabel={`${k.ad} detayını aç`}
        >
          <View style={[st.afisKutu, satir ? st.afisKutuSatir : st.afisKutuSutun]}>
            <AfisIcerik k={k} bilgi={bilgi} />
            <View style={st.turEtiketKonum}>
              <Kutu off={3} kenarK={3} bg={bilgi.bg} icStyle={st.turEtiket}>
                <Ikon ad={bilgi.ikon} boyut={15} kalin />
                <T style={st.turEtiketYazi}>{k.tur}</T>
              </Kutu>
            </View>
          </View>

          <View style={st.govde}>
            <T style={st.kartBaslik} numberOfLines={2}>{k.ad}</T>
            <View style={st.meta}>
              <View style={[st.etiket, { backgroundColor: R.beyaz }]}><T style={st.etiketYazi}>{String(k.yil)}</T></View>
              <View><DurumEtiketi k={k} onDurum={onDurum} /></View>
            </View>
            <View style={st.yildizlar} accessible accessibilityRole="image" accessibilityLabel={`Puan: ${puan} / 5`}>
              {[1, 2, 3, 4, 5].map((n) => (
                <Ikon key={n} ad="yildiz" boyut={22} dolgu={n <= puan ? R.sari : undefined} />
              ))}
              {puan === 0 && <T style={st.puansiz}>Puanlanmamış</T>}
            </View>
            {k.aciklama ? (
              <T style={st.aciklama} numberOfLines={4}>{k.aciklama}</T>
            ) : (
              <T style={[st.aciklama, { opacity: 0.5, fontStyle: 'italic' }]}>Açıklama eklenmemiş.</T>
            )}
            {k.aciklama && k.aciklama.length > 160 ? <T style={st.devami}>Devamı için dokun →</T> : null}
          </View>
        </Pressable>

        {/* Alt şerit: kartın tüm genişliği */}
        <View style={st.kartAlt}>
          {k.trailerKey ? (
            <BrutalBtn bg={R.sari} onPress={() => onFragman(k)} icStyle={{ paddingVertical: 12 }} accessibilityLabel="Fragman izle">
              <Ikon ad="oynat" boyut={26} dolu />
              <T style={[st.btnYazi, { fontSize: 22, letterSpacing: 0.6 }]}>FRAGMAN İZLE</T>
            </BrutalBtn>
          ) : null}

          {platformVar && (
            <View style={{ gap: 8 }}>
              <View style={st.platformBaslik}>
                <T style={st.platformBaslikYazi}>NEREDEN İZLENİR? (TR)</T>
                <T style={[st.platformBaslikYazi, { opacity: 0.6, letterSpacing: 0 }]}>JustWatch</T>
              </View>
              <View style={st.platformSatir}>
                {liste.slice(0, GOSTERILEN_PLATFORM).map((p) => {
                  const r = platformRengi(p);
                  return (
                    <BrutalBtn
                      key={`${p.id}-${p.ad}`}
                      off={4}
                      kenarK={3}
                      bg={r.bg}
                      icStyle={st.platformIc}
                      onPress={() => onPlatform(k.id, p.id)}
                      accessibilityLabel={`${p.ad} üzerinde izle`}
                    >
                      <Ikon ad="disari" boyut={14} renk={r.yazi} kalin />
                      <T style={[st.platformYazi, { color: r.yazi }]}>{p.ad}</T>
                    </BrutalBtn>
                  );
                })}
                {liste.length > GOSTERILEN_PLATFORM && (
                  <BrutalBtn
                    off={4}
                    kenarK={3}
                    bg={R.beyaz}
                    icStyle={st.platformIc}
                    onPress={() => onPlatform(k.id, 0)}
                    accessibilityLabel="Tüm platformları gör"
                  >
                    <T style={st.platformYazi}>{`+${liste.length - GOSTERILEN_PLATFORM}`}</T>
                  </BrutalBtn>
                )}
              </View>
            </View>
          )}

          <View style={st.kartButonlar}>
            <BrutalBtn bg={R.yesil} style={{ flex: 1 }} onPress={() => onDuzenle(k.id)} accessibilityLabel="Düzenle">
              <Ikon ad="duzenle" boyut={18} kalin />
              <T style={[st.btnYazi, st.kucukYazi]}>Düzenle</T>
            </BrutalBtn>
            <BrutalBtn bg={R.pembe} style={{ flex: 1 }} disabled={silMesgul} onPress={sil} accessibilityLabel="Sil">
              <Ikon ad="sil" boyut={18} kalin />
              <T style={[st.btnYazi, st.kucukYazi]}>Sil</T>
            </BrutalBtn>
          </View>
        </View>
      </Kutu>
    </Animated.View>
  );
}

// ============================================================
//  BOŞ DURUM
// ============================================================
function BosDurum({ aramaVar, ekle, temizle }) {
  const a = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const l = Animated.loop(
      Animated.sequence([
        Animated.timing(a, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(a, { toValue: 0, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ])
    );
    l.start();
    return () => l.stop();
  }, [a]);
  return (
    <View style={st.bosDis}>
      <Animated.View
        style={{
          width: '100%',
          maxWidth: 448,
          transform: [
            { rotate: a.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] }) },
            { translateY: a.interpolate({ inputRange: [0, 1], outputRange: [0, -6] }) },
          ],
        }}
      >
        <Kutu off={10} bg={R.krem} icStyle={{ padding: 32, alignItems: 'center' }}>
          <Kutu off={6} bg={R.sari} style={{ marginBottom: 24 }} icStyle={st.bosIkonKutu}>
            <Ikon ad={aramaVar ? 'ara-yok' : 'bos'} boyut={64} />
          </Kutu>
          <T style={st.bosBaslik}>{aramaVar ? 'Eşleşme yok' : 'Henüz kayıt yok'}</T>
          <T style={st.bosMetin}>
            {aramaVar ? 'Arama, tür ya da durum filtresini değiştirmeyi dene.' : 'Arşivin bomboş. İlk filmini, dizini veya kitabını ekle.'}
          </T>
          {aramaVar ? (
            <BrutalBtn bg={R.cam} onPress={temizle} accessibilityLabel="Filtreleri temizle">
              <Ikon ad="kapat" boyut={22} kalin />
              <T style={[st.btnYazi, { fontSize: 20 }]}>Filtreleri temizle</T>
            </BrutalBtn>
          ) : (
            <BrutalBtn bg={R.sari} onPress={ekle} accessibilityLabel="İlk kaydı ekle">
              <T style={[st.btnYazi, { fontSize: 20 }]}>İlk kaydı ekle</T>
            </BrutalBtn>
          )}
        </Kutu>
      </Animated.View>
    </View>
  );
}

// ============================================================
//  FORM OKUMA / ARAYÜZ DOĞRULAMASI (ekleme ve düzenleme ortak)
// ============================================================
function formVerisiniDogrula(f, hataVer, setHata) {
  setHata(null);
  const yilMetni = String(f.yil).trim();
  const veri = {
    tur: f.tur,
    ad: f.ad.trim(),
    yil: yilMetni === '' ? NaN : Number(yilMetni),
    durum: f.durum,
    gorselUrl: f.gorsel.trim(),
    aciklama: f.aciklama.trim(),
    puan: f.puan,
  };
  // Yalnızca verildiyse ekle: düzenleme formu göndermez, mevcut fragman korunur
  if (f.trailerKey !== undefined) veri.trailerKey = f.trailerKey;

  if (!veri.ad) { hataVer('ad', 'Ad boş bırakılamaz.'); return null; }
  if (!Number.isInteger(veri.yil)) { hataVer('yil', 'Yıl geçerli bir sayı olmalı.'); return null; }
  if (veri.gorselUrl && !HTTP_URL.test(veri.gorselUrl)) {
    hataVer('gorsel', 'Görsel URL http:// veya https:// ile başlamalı.');
    return null;
  }
  return veri;
}

// ============================================================
//  EKLE GÖRÜNÜMÜ
// ============================================================
function EkleGorunum({ aktif, genis, sm, eklendi }) {
  const [tur, setTur] = useState('Film');
  const [ad, setAd] = useState('');
  const [yil, setYil] = useState('');
  const [durum, setDurum] = useState('Planlandı');
  const [gorsel, setGorsel] = useState('');
  const [aciklama, setAciklama] = useState('');
  const [puan, setPuan] = useState(0);
  const [trailerKey, setTrailerKey] = useState('');
  const [platformVerisi, setPlatformVerisi] = useState(null);
  const [hata, setHata] = useState(null);
  const [araniyor, setAraniyor] = useState(false);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  const adRef = useRef(null);
  const yilRef = useRef(null);
  const gorselRef = useRef(null);
  const refs = { ad: adRef, yil: yilRef, gorsel: gorselRef };

  useEffect(() => {
    if (!aktif) return undefined;
    const z = setTimeout(() => adRef.current && adRef.current.focus(), 50);
    return () => clearTimeout(z);
  }, [aktif]);

  // Otomatik doldur butonunun yükleniyor nabzı (yeşil <-> sarı)
  const nabiz = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!araniyor) { nabiz.setValue(0); return undefined; }
    const l = Animated.loop(
      Animated.sequence([
        Animated.timing(nabiz, { toValue: 1, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
        Animated.timing(nabiz, { toValue: 0, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
      ])
    );
    l.start();
    return () => l.stop();
  }, [araniyor, nabiz]);
  const nabizBg = nabiz.interpolate({ inputRange: [0, 1], outputRange: [R.yesil, R.sari] });

  const hataVer = (alan, mesaj) => {
    setHata({ alan, n: Date.now() });
    if (refs[alan].current) refs[alan].current.focus();
    showToast(mesaj, 'warning');
  };

  // Başlık ya da tür değişirse, önceki aramadan gelen fragman/platform verisi geçersizdir
  const fragmanSifirla = () => { setTrailerKey(''); setPlatformVerisi(null); };

  const otomatikDoldur = async () => {
    setHata(null);
    const baslik = ad.trim();
    if (!baslik) {
      setHata({ alan: 'ad', n: Date.now() });
      if (adRef.current) adRef.current.focus();
      showToast('Önce bir başlık yaz.', 'warning');
      return;
    }
    setAraniyor(true);
    try {
      const sonuc = await api.ara({ tur, baslik });
      if (!sonuc.ok) throw new Error(sonuc.error);
      const d = sonuc.data;
      const uyarilar = [];
      const bilgiler = [];

      if (d.tur && d.tur !== tur) {
        setTur(d.tur);
        bilgiler.push(`tür "${d.tur}" olarak ayarlandı`);
      }
      if (d.yil) setYil(String(d.yil));
      else uyarilar.push('yıl bulunamadı');

      if (d.gorselUrl) setGorsel(d.gorselUrl);
      else uyarilar.push('görsel yok, placeholder kullanılacak');

      if (d.aciklamaVar || aciklama.trim() === '') setAciklama(d.aciklama);
      if (!d.aciklamaVar) uyarilar.push('Türkçe özet bulunamadı');

      setPlatformVerisi(
        d.tmdbId
          ? {
              tmdbId: d.tmdbId,
              tmdbTur: d.tmdbTur,
              platformlar: d.platformlar || [],
              izleLink: d.izleLink || '',
              platformTarihi: d.platformTarihi || 0,
            }
          : null
      );
      if (d.platformlar && d.platformlar.length) bilgiler.push(`TR'de ${d.platformlar.length} platformda izlenebilir`);

      setTrailerKey(d.trailerKey || '');
      if (!d.trailerKey && d.tur !== 'Kitap') uyarilar.push('fragman bulunamadı');

      const notlar = [...bilgiler, ...uyarilar];
      showToast(
        notlar.length ? `"${d.ad}" bulundu (${notlar.join('; ')}).` : `"${d.ad}" bulundu, alanlar dolduruldu!`,
        uyarilar.length ? 'warning' : 'success'
      );
    } catch (err) {
      showToast(err.message || 'Veri çekilemedi.', 'error');
    } finally {
      setAraniyor(false);
    }
  };

  const formGonder = async () => {
    const veri = formVerisiniDogrula({ tur, ad, yil, durum, gorsel, aciklama, puan, trailerKey }, hataVer, setHata);
    if (!veri) return;
    if (platformVerisi) Object.assign(veri, platformVerisi);

    setKaydediliyor(true);
    try {
      const sonuc = await api.ekle(veri);
      if (!sonuc.ok) throw new Error(sonuc.error);
      eklendi(sonuc.data);
      showToast(`"${sonuc.data.ad}" arşive eklendi!`, 'success');
      setTur('Film'); setAd(''); setYil(''); setDurum('Planlandı'); setGorsel(''); setAciklama('');
      setPuan(0); setTrailerKey(''); setPlatformVerisi(null); setHata(null);
      if (adRef.current) adRef.current.focus();
    } catch (err) {
      showToast(err.message || 'Kayıt eklenemedi.', 'error');
    } finally {
      setKaydediliyor(false);
    }
  };

  return (
    <View>
      <T style={[st.h2, genis && st.h2Genis, { marginBottom: 32 }]}>Yeni kayıt</T>
      <Kutu off={10} bg={R.krem} style={{ maxWidth: 672 }} icStyle={[st.form, genis && st.formGenis]}>
        <View>
          <T style={st.etiketBaslik}>Tür</T>
          <TurSecici deger={tur} degistir={(t) => { if (t !== tur) { setTur(t); fragmanSifirla(); } }} />
        </View>

        <View>
          <T style={st.etiketBaslik}>Ad</T>
          <View style={{ flexDirection: sm ? 'row' : 'column', gap: 11, alignItems: sm ? 'stretch' : 'stretch' }}>
            <BrutalInput
              ref={adRef}
              style={sm ? { flex: 1 } : null}
              value={ad}
              onChangeText={(v) => { setAd(v); fragmanSifirla(); }}
              maxLength={100}
              placeholder="Örn: Esaretin Bedeli"
              hatali={hata && hata.alan === 'ad'}
              titret={hata && hata.alan === 'ad' ? hata.n : 0}
              returnKeyType="search"
              onSubmitEditing={otomatikDoldur}
            />
            <BrutalBtn
              bg={R.yesil}
              bgAnim={araniyor ? nabizBg : undefined}
              disabled={araniyor}
              onPress={otomatikDoldur}
              style={sm ? { maxWidth: 192 } : null}
              icStyle={{ flex: sm ? 1 : undefined }}
              accessibilityLabel="İnternetten Çek / Otomatik Doldur"
            >
              {araniyor ? <DonenIkon ad="yukleniyor" boyut={20} kalin /> : <Ikon ad="kure" boyut={20} kalin />}
              <T style={[st.btnYazi, st.kucukYazi, { flexShrink: 1, lineHeight: 17 }]}>
                {araniyor ? 'Aranıyor...' : 'İnternetten Çek / Otomatik Doldur'}
              </T>
            </BrutalBtn>
          </View>
          <T style={st.ipucu}>
            Film ve diziler TMDB'den, kitaplar Google Books'tan Türkçe olarak çekilir. Yıl, görsel ve özet otomatik dolar.
          </T>
          {trailerKey ? (
            <View style={st.fragmanRozet}>
              <Ikon ad="film" boyut={18} kalin />
              <T style={st.rozetYazi}>Fragman bulundu, karta eklenecek</T>
            </View>
          ) : null}
        </View>

        <View style={[st.ikiliSatir, sm && { flexDirection: 'row' }]}>
          <View style={sm ? { flex: 1 } : null}>
            <T style={st.etiketBaslik}>Yıl</T>
            <BrutalInput
              ref={yilRef}
              value={yil}
              onChangeText={setYil}
              keyboardType="number-pad"
              placeholder="Örn: 1994"
              hatali={hata && hata.alan === 'yil'}
              titret={hata && hata.alan === 'yil' ? hata.n : 0}
            />
          </View>
          <View style={sm ? { flex: 1 } : null}>
            <T style={st.etiketBaslik}>Durum</T>
            <Secici deger={durum} secenekler={DURUM_SECENEK} degistir={setDurum} etiket="Durum" />
          </View>
        </View>

        <View>
          <T style={st.etiketBaslik}>Görsel URL</T>
          <BrutalInput
            ref={gorselRef}
            value={gorsel}
            onChangeText={setGorsel}
            maxLength={1000}
            keyboardType="url"
            autoCapitalize="none"
            autoCorrect={false}
            placeholder="https://.../afis.jpg (isteğe bağlı)"
            hatali={hata && hata.alan === 'gorsel'}
            titret={hata && hata.alan === 'gorsel' ? hata.n : 0}
          />
        </View>

        <View>
          <T style={st.etiketBaslik}>Açıklama (Özet)</T>
          <BrutalInput
            value={aciklama}
            onChangeText={setAciklama}
            multiline
            numberOfLines={5}
            maxLength={1000}
            placeholder="Konu özeti ya da kendi notların (isteğe bağlı)"
          />
        </View>

        <View>
          <T style={st.etiketBaslik}>Puan</T>
          <YildizSecici deger={puan} degistir={setPuan} />
        </View>

        <BrutalBtn bg={R.sari} disabled={kaydediliyor} onPress={formGonder} icStyle={{ paddingVertical: 16 }} accessibilityLabel="Arşive ekle">
          <T style={[st.btnYazi, { fontSize: 24 }]}>Arşive ekle</T>
        </BrutalBtn>
      </Kutu>
    </View>
  );
}

// ============================================================
//  DÜZENLE MODALI
// ============================================================
function DuzenleModal({ kayit, kapat, kaydedildi, sm, toastKatmani }) {
  const [tur, setTur] = useState(TURLER.includes(kayit.tur) ? kayit.tur : undefined);
  const [ad, setAd] = useState(kayit.ad || '');
  const [yil, setYil] = useState(kayit.yil == null ? '' : String(kayit.yil));
  const [durum, setDurum] = useState(DURUMLAR.includes(kayit.durum) ? kayit.durum : DURUMLAR[0]);
  const [gorsel, setGorsel] = useState(kayit.gorselUrl || '');
  const [aciklama, setAciklama] = useState(kayit.aciklama || '');
  const [puan, setPuan] = useState(Number(kayit.puan) || 0);
  const [hata, setHata] = useState(null);
  const [mesgul, setMesgul] = useState(false);
  const adRef = useRef(null);
  const yilRef = useRef(null);
  const gorselRef = useRef(null);
  const refs = { ad: adRef, yil: yilRef, gorsel: gorselRef };

  useEffect(() => {
    const z = setTimeout(() => adRef.current && adRef.current.focus(), 350);
    return () => clearTimeout(z);
  }, []);

  const hataVer = (alan, mesaj) => {
    setHata({ alan, n: Date.now() });
    if (refs[alan].current) refs[alan].current.focus();
    showToast(mesaj, 'warning');
  };

  const kaydet = async () => {
    const veri = formVerisiniDogrula({ tur, ad, yil, durum, gorsel, aciklama, puan }, hataVer, setHata);
    if (!veri) return;
    setMesgul(true);
    try {
      const sonuc = await api.guncelle({ id: kayit.id, ...veri });
      if (!sonuc.ok) throw new Error(sonuc.error);
      kaydedildi(sonuc.data);
      showToast(`"${sonuc.data.ad}" güncellendi!`, 'success');
    } catch (err) {
      showToast(err.message || 'Kayıt güncellenemedi.', 'error');
      setMesgul(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={kapat} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={st.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={kapat} accessibilityLabel="Kapat" />
          <AnimKutu style={st.modalKutuDis}>
            <Kutu off={12} bg={R.krem} style={{ flexShrink: 1 }} icStyle={{ flexShrink: 1 }}>
              <View style={[st.modalUst, { backgroundColor: R.yesil }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <Ikon ad="duzenle" boyut={24} kalin />
                  <T style={st.modalBaslik}>Kaydı düzenle</T>
                </View>
                <BrutalBtn bg={R.pembe} onPress={kapat} icStyle={st.kucukBtnIc} accessibilityLabel="Kapat">
                  <Ikon ad="kapat" boyut={20} kalin />
                </BrutalBtn>
              </View>

              <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={st.modalGovde} keyboardShouldPersistTaps="handled">
                <View>
                  <T style={st.etiketBaslikK}>Tür</T>
                  <TurSecici deger={tur} degistir={setTur} />
                </View>
                <View>
                  <T style={st.etiketBaslikK}>Ad</T>
                  <BrutalInput
                    ref={adRef}
                    value={ad}
                    onChangeText={setAd}
                    maxLength={100}
                    hatali={hata && hata.alan === 'ad'}
                    titret={hata && hata.alan === 'ad' ? hata.n : 0}
                  />
                </View>
                <View style={[st.ikiliSatir, { gap: 15 }, sm && { flexDirection: 'row' }]}>
                  <View style={sm ? { flex: 1 } : null}>
                    <T style={st.etiketBaslikK}>Yıl</T>
                    <BrutalInput
                      ref={yilRef}
                      value={yil}
                      onChangeText={setYil}
                      keyboardType="number-pad"
                      hatali={hata && hata.alan === 'yil'}
                      titret={hata && hata.alan === 'yil' ? hata.n : 0}
                    />
                  </View>
                  <View style={sm ? { flex: 1 } : null}>
                    <T style={st.etiketBaslikK}>Durum</T>
                    <Secici deger={durum} secenekler={DURUM_SECENEK} degistir={setDurum} etiket="Durum" />
                  </View>
                </View>
                <View>
                  <T style={st.etiketBaslikK}>Görsel URL</T>
                  <BrutalInput
                    ref={gorselRef}
                    value={gorsel}
                    onChangeText={setGorsel}
                    maxLength={1000}
                    keyboardType="url"
                    autoCapitalize="none"
                    autoCorrect={false}
                    placeholder="https://.../afis.jpg"
                    hatali={hata && hata.alan === 'gorsel'}
                    titret={hata && hata.alan === 'gorsel' ? hata.n : 0}
                  />
                </View>
                <View>
                  <T style={st.etiketBaslikK}>Açıklama (Özet)</T>
                  <BrutalInput value={aciklama} onChangeText={setAciklama} multiline numberOfLines={5} maxLength={1000} />
                </View>
                <View>
                  <T style={st.etiketBaslikK}>Puan</T>
                  <YildizSecici deger={puan} degistir={setPuan} />
                </View>
                <View style={{ flexDirection: 'row', gap: 10, paddingTop: 8 }}>
                  <BrutalBtn bg={R.beyaz} style={{ flex: 1 }} onPress={kapat} accessibilityLabel="İptal">
                    <T style={st.btnYazi}>İptal</T>
                  </BrutalBtn>
                  <BrutalBtn bg={R.yesil} style={{ flex: 1 }} disabled={mesgul} onPress={kaydet} accessibilityLabel="Değişiklikleri kaydet">
                    <T style={[st.btnYazi, { textAlign: 'center' }]}>Değişiklikleri kaydet</T>
                  </BrutalBtn>
                </View>
              </ScrollView>
            </Kutu>
          </AnimKutu>
          {toastKatmani}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ============================================================
//  FRAGMAN MODALI (önizleme + YouTube'da aç)
// ============================================================
function VideoModal({ kayit, kapat, ekranW, ekranH, toastKatmani }) {
  const genislik = Math.max(260, Math.min(896, ekranW - 32, ((ekranH - 144) * 16) / 9));
  const [yuklendi, setYuklendi] = useState(false);
  const [hata, setHata] = useState(false);
  const kod = encodeURIComponent(kayit.trailerKey);
  const gommeUrl = `https://www.youtube.com/embed/${kod}?autoplay=1&playsinline=1&rel=0&modestbranding=1&origin=${encodeURIComponent(FRAGMAN_KAYNAK)}`;
  const kapakUrl = `https://img.youtube.com/vi/${kod}/hqdefault.jpg`;
  const disariAc = async () => {
    const sonuc = await api.youtubeAc(kayit.trailerKey);
    if (!sonuc.ok) { showToast(sonuc.error || 'YouTube açılamadı.', 'error'); return; }
    kapat(); // Tarayıcıda açılırken uygulamadaki video sesi kapansın
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={kapat} statusBarTranslucent supportedOrientations={['portrait', 'landscape']}>
      <View style={st.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={kapat} accessibilityLabel="Kapat" />
        <AnimKutu style={{ width: genislik }}>
          <Kutu off={12} bg={R.krem}>
            <View style={st.videoUst}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 140 }}>
                <Ikon ad="oynat" boyut={24} dolu />
                <T style={st.videoBaslik} numberOfLines={1}>{kayit.ad}</T>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <BrutalBtn bg={R.cam} onPress={disariAc} icStyle={st.kucukBtnIc} accessibilityLabel="YouTube'da aç">
                  <Ikon ad="disari" boyut={16} kalin />
                  <T style={[st.btnYazi, st.kucukYazi]}>YouTube'da aç</T>
                </BrutalBtn>
                <BrutalBtn bg={R.pembe} onPress={kapat} icStyle={st.kucukBtnIc} accessibilityLabel="Kapat">
                  <Ikon ad="kapat" boyut={18} kalin />
                  <T style={[st.btnYazi, { fontSize: 18 }]}>Kapat</T>
                </BrutalBtn>
              </View>
            </View>
            {/* Uygulama içi YouTube oynatıcı. Modal kapanınca WebView tamamen silinir -> ses de kesilir */}
            <View style={st.videoAlani}>
              {!hata ? (
                <WebView
                  source={{ uri: gommeUrl, headers: { Referer: `${FRAGMAN_KAYNAK}/` } }}
                  style={{ flex: 1, backgroundColor: R.siyah }}
                  javaScriptEnabled
                  domStorageEnabled
                  allowsInlineMediaPlayback
                  allowsFullscreenVideo
                  mediaPlaybackRequiresUserAction={false}
                  allowsAirPlayForMediaPlayback
                  originWhitelist={['*']}
                  onLoadEnd={() => setYuklendi(true)}
                  onError={() => setHata(true)}
                  onShouldStartLoadWithRequest={(istek) => {
                    if (istek.isTopFrame === false) return true;
                    if (/youtube(-nocookie)?\.com\/embed\//i.test(istek.url) || istek.url.startsWith('about:')) return true;
                    // Oynatıcı içinden YouTube'a giden bağlantılar dışarıda açılır
                    Linking.openURL(istek.url).catch(() => {});
                    return false;
                  }}
                />
              ) : (
                <Pressable onPress={() => { titres(); disariAc(); }} style={StyleSheet.absoluteFill} accessibilityLabel="YouTube'da aç">
                  <Image source={{ uri: kapakUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  <View style={st.videoOynat}>
                    <View style={st.videoHataEtiket}>
                      <T style={st.videoHataYazi}>Oynatılamadı — YouTube'da açmak için dokun</T>
                    </View>
                  </View>
                </Pressable>
              )}
              {!yuklendi && !hata && (
                <View pointerEvents="none" style={st.videoOynat}>
                  <Kutu off={6} bg={R.sari} icStyle={st.videoOynatKutu}>
                    <DonenIkon ad="yukleniyor" boyut={40} kalin />
                  </Kutu>
                </View>
              )}
            </View>
          </Kutu>
        </AnimKutu>
        {toastKatmani}
      </View>
    </Modal>
  );
}

// ============================================================
//  DETAY EKRANI (karta dokununca açılır)
// ============================================================
function DetayModal({ kayit: k, kapat, onDurum, onDuzenle, onSil, onFragman, onPlatform, ekranH, genis, icModaller, toastKatmani }) {
  const bilgi = TUR_BILGI[k.tur] || TUR_BILGI.Film;
  const [silMesgul, setSilMesgul] = useState(false);
  const puan = Number(k.puan) || 0;
  const liste = Array.isArray(k.platformlar) ? k.platformlar : [];
  const platformVar = k.tur !== 'Kitap' && liste.length > 0;
  const afisH = Math.round(Math.min(ekranH * 0.5, 440));
  const eklenme = Number(k.eklenmeTarihi)
    ? new Date(Number(k.eklenmeTarihi)).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })
    : '';

  const sil = async () => {
    setSilMesgul(true);
    const ok = await onSil(k.id);
    if (!ok) setSilMesgul(false);
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={kapat} statusBarTranslucent>
      <View style={st.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={kapat} accessibilityLabel="Kapat" />
        <AnimKutu style={[st.modalKutuDis, { maxWidth: genis ? 640 : 576, maxHeight: '92%' }]}>
          <Kutu off={12} bg={R.krem} style={{ flexShrink: 1 }} icStyle={{ flexShrink: 1 }}>
            {/* Başlık şeridi: türün rengiyle */}
            <View style={[st.modalUst, { backgroundColor: bilgi.bg }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                <Ikon ad={bilgi.ikon} boyut={24} kalin />
                <T style={[st.modalBaslik, { fontSize: 20 }]}>{k.tur}</T>
              </View>
              <BrutalBtn bg={R.beyaz} onPress={kapat} icStyle={st.kucukBtnIc} accessibilityLabel="Kapat">
                <Ikon ad="kapat" boyut={20} kalin />
              </BrutalBtn>
            </View>

            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ paddingBottom: 4 }}>
              {/* Büyük afiş */}
              <View style={[st.afisKutu, { width: '100%', height: afisH, borderBottomWidth: 4 }]}>
                <AfisIcerik k={k} bilgi={bilgi} />
              </View>

              <View style={st.detayGovde}>
                <T style={st.detayBaslik} selectable>{k.ad}</T>

                <View style={st.meta}>
                  <View style={[st.etiket, { backgroundColor: R.beyaz, paddingVertical: 4, paddingHorizontal: 10 }]}>
                    <T style={[st.etiketYazi, { fontSize: 16 }]}>{String(k.yil)}</T>
                  </View>
                  <View><DurumEtiketi k={k} onDurum={onDurum} buyuk /></View>
                </View>
                <T style={st.detayIpucu}>Duruma dokun: sıradakine geç · Basılı tut: tüm durumlar</T>

                <View style={st.yildizlar} accessible accessibilityRole="image" accessibilityLabel={`Puan: ${puan} / 5`}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Ikon key={n} ad="yildiz" boyut={28} dolgu={n <= puan ? R.sari : undefined} />
                  ))}
                  <T style={[st.puansiz, puan > 0 && { opacity: 1, fontWeight: '900' }]}>
                    {puan === 0 ? 'Puanlanmamış' : `${puan} / 5`}
                  </T>
                </View>

                {/* Tam açıklama (kesilmeden) */}
                <View style={st.detayBolum}>
                  <T style={st.detayBolumBaslik}>Özet</T>
                  {k.aciklama ? (
                    <T style={st.detayAciklama} selectable>{k.aciklama}</T>
                  ) : (
                    <T style={[st.detayAciklama, { opacity: 0.5, fontStyle: 'italic' }]}>Açıklama eklenmemiş.</T>
                  )}
                </View>

                {k.trailerKey ? (
                  <BrutalBtn bg={R.sari} onPress={() => onFragman(k)} icStyle={{ paddingVertical: 12 }} accessibilityLabel="Fragman izle">
                    <Ikon ad="oynat" boyut={26} dolu />
                    <T style={[st.btnYazi, { fontSize: 22, letterSpacing: 0.6 }]}>FRAGMAN İZLE</T>
                  </BrutalBtn>
                ) : null}

                {/* Bütün platformlar (kartta en fazla 4 görünür) */}
                {platformVar && (
                  <View style={st.detayBolum}>
                    <View style={st.platformBaslik}>
                      <T style={st.detayBolumBaslik}>Nereden izlenir? (TR)</T>
                      <T style={[st.platformBaslikYazi, { opacity: 0.6, letterSpacing: 0 }]}>JustWatch</T>
                    </View>
                    <View style={st.platformSatir}>
                      {liste.map((p) => {
                        const r = platformRengi(p);
                        return (
                          <BrutalBtn
                            key={`${p.id}-${p.ad}`}
                            off={4}
                            kenarK={3}
                            bg={r.bg}
                            icStyle={st.platformIc}
                            onPress={() => onPlatform(k.id, p.id)}
                            accessibilityLabel={`${p.ad} üzerinde izle`}
                          >
                            <Ikon ad="disari" boyut={14} renk={r.yazi} kalin />
                            <T style={[st.platformYazi, { color: r.yazi }]}>{p.ad}</T>
                          </BrutalBtn>
                        );
                      })}
                    </View>
                    {k.izleLink ? (
                      <Pressable onPress={() => { titres(); onPlatform(k.id, 0); }} hitSlop={6}>
                        <T style={st.detayLink}>Tüm seçenekleri JustWatch'ta gör →</T>
                      </Pressable>
                    ) : null}
                  </View>
                )}

                {eklenme ? <T style={st.detayIpucu}>{`Arşive eklenme: ${eklenme}`}</T> : null}

                <View style={[st.kartButonlar, { paddingTop: 4 }]}>
                  <BrutalBtn bg={R.yesil} style={{ flex: 1 }} onPress={() => onDuzenle(k.id)} accessibilityLabel="Düzenle">
                    <Ikon ad="duzenle" boyut={18} kalin />
                    <T style={st.btnYazi}>Düzenle</T>
                  </BrutalBtn>
                  <BrutalBtn bg={R.pembe} style={{ flex: 1 }} disabled={silMesgul} onPress={sil} accessibilityLabel="Sil">
                    <Ikon ad="sil" boyut={18} kalin />
                    <T style={st.btnYazi}>Sil</T>
                  </BrutalBtn>
                </View>
              </View>
            </ScrollView>
          </Kutu>
        </AnimKutu>
        {toastKatmani}
      </View>
      {/* Detaydan açılan fragman / düzenleme pencereleri bu modalın üstünde açılır */}
      {icModaller}
    </Modal>
  );
}

// ============================================================
//  YEDEĞİ YÜKLE (İÇE AKTAR) MODALI
// ============================================================
function IceAktarModal({ kapat, yukle, toastKatmani }) {
  const [metin, setMetin] = useState('');
  const [mesgul, setMesgul] = useState(false);
  const gonder = async () => {
    if (!metin.trim()) { showToast('Önce yedek içeriğini yapıştır.', 'warning'); return; }
    setMesgul(true);
    const ok = await yukle(metin);
    if (!ok) setMesgul(false);
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={kapat} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={st.overlay}>
          <Pressable style={StyleSheet.absoluteFill} onPress={kapat} accessibilityLabel="Kapat" />
          <AnimKutu style={st.modalKutuDis}>
            <Kutu off={12} bg={R.krem} style={{ flexShrink: 1 }} icStyle={{ flexShrink: 1 }}>
              <View style={[st.modalUst, { backgroundColor: R.mavi }]}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <Ikon ad="yukle" boyut={24} kalin />
                  <T style={[st.modalBaslik, { fontSize: 20, flexShrink: 1 }]}>Yedeği Yükle (İçe Aktar)</T>
                </View>
                <BrutalBtn bg={R.pembe} onPress={kapat} icStyle={st.kucukBtnIc} accessibilityLabel="Kapat">
                  <Ikon ad="kapat" boyut={20} kalin />
                </BrutalBtn>
              </View>
              <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={st.modalGovde} keyboardShouldPersistTaps="handled">
                <T style={[st.ipucu, { marginTop: 0 }]}>
                  Yedek (.json) dosyasının içeriğini aşağıya yapıştır. Mevcut kayıtların yerine yedektekiler yüklenir.
                </T>
                <BrutalInput
                  value={metin}
                  onChangeText={setMetin}
                  multiline
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder='{"kayitlar": [ ... ]}'
                  inputStyle={{ minHeight: 200, fontSize: 13, fontWeight: '600' }}
                />
                <View style={{ flexDirection: 'row', gap: 10, paddingTop: 8 }}>
                  <BrutalBtn bg={R.beyaz} style={{ flex: 1 }} onPress={kapat} accessibilityLabel="İptal">
                    <T style={st.btnYazi}>İptal</T>
                  </BrutalBtn>
                  <BrutalBtn bg={R.mavi} style={{ flex: 1 }} disabled={mesgul} onPress={gonder} accessibilityLabel="Yükle">
                    <Ikon ad="yukle" boyut={18} kalin />
                    <T style={st.btnYazi}>Yükle</T>
                  </BrutalBtn>
                </View>
              </ScrollView>
            </Kutu>
          </AnimKutu>
          {toastKatmani}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// ============================================================
//  İSTATİSTİK
// ============================================================
function CubukSatiri({ etiket, adet, toplam, renk, son }) {
  const yuzde = toplam === 0 ? 0 : Math.round((adet / toplam) * 100);
  const w = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(w, { toValue: yuzde, duration: 800, easing: Easing.bezier(0.2, 0.9, 0.3, 1), useNativeDriver: false }).start();
  }, [yuzde, w]);
  return (
    <View style={{ marginBottom: son ? 0 : 16 }}>
      <View style={st.cubukUst}>
        {typeof etiket === 'string' ? <T style={st.cubukYazi}>{etiket}</T> : etiket}
        <T style={st.cubukYazi}>{`${adet} (%${yuzde})`}</T>
      </View>
      <View style={st.cubukZemin}>
        <Animated.View
          style={[
            st.cubukDolgu,
            {
              backgroundColor: renk,
              borderRightWidth: yuzde === 0 ? 0 : 4,
              width: w.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }),
            },
          ]}
        />
      </View>
    </View>
  );
}

function IstatistikGorunum({ kayitlar, genis, lg }) {
  const toplam = kayitlar.length;
  const turKart = (
    <Kutu off={8} bg={R.krem} style={lg ? { flex: 1 } : null} icStyle={[st.istatIc, lg && { flex: 1 }]}>
      <T style={st.istatBaslik}>Türlere göre</T>
      {Object.keys(TUR_BILGI).map((tur, i, d) => (
        <CubukSatiri
          key={tur}
          son={i === d.length - 1}
          etiket={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ikon ad={TUR_BILGI[tur].ikon} boyut={20} kalin />
              <T style={st.cubukYazi}>{tur}</T>
            </View>
          }
          adet={kayitlar.filter((k) => k.tur === tur).length}
          toplam={toplam}
          renk={TUR_BILGI[tur].bg}
        />
      ))}
    </Kutu>
  );
  const durumKart = (
    <Kutu off={8} bg={R.krem} style={lg ? { flex: 1 } : null} icStyle={[st.istatIc, lg && { flex: 1 }]}>
      <T style={st.istatBaslik}>Durumlara göre</T>
      {Object.keys(DURUM_RENK).map((d, i, a) => (
        <CubukSatiri
          key={d}
          son={i === a.length - 1}
          etiket={d}
          adet={kayitlar.filter((k) => k.durum === d).length}
          toplam={toplam}
          renk={DURUM_RENK[d]}
        />
      ))}
    </Kutu>
  );
  return (
    <View>
      <T style={[st.h2, genis && st.h2Genis, { marginBottom: 32 }]}>İstatistik</T>
      <View style={{ maxWidth: 1024, gap: 16 }}>
        <Kutu off={8} bg={R.pembe} icStyle={st.toplamIc}>
          <T style={[st.toplamBaslik, genis && { fontSize: 30 }]}>Toplam kayıt</T>
          <T style={[st.toplamSayi, genis && { fontSize: 96, lineHeight: 100 }]}>{String(toplam)}</T>
        </Kutu>
        {lg ? (
          <View style={{ flexDirection: 'row', gap: 16, alignItems: 'stretch' }}>{turKart}{durumKart}</View>
        ) : (
          <>{turKart}{durumKart}</>
        )}
      </View>
    </View>
  );
}

// ============================================================
//  SOL MENÜ / ÜST MENÜ
// ============================================================
function NavBtn({ n, aktif, genis, etiketli, onPress }) {
  return (
    <Pressable
      onPress={() => { titres(); onPress(); }}
      style={genis ? null : { flex: 1 }}
      accessibilityRole="button"
      accessibilityState={{ selected: aktif }}
      accessibilityLabel={n.yazi}
    >
      {({ pressed }) => {
        let tx = 0;
        let ty = 0;
        let golge = null;
        if (aktif) {
          if (genis) {
            tx = 10;
            golge = { left: 4, top: 6, right: -4, bottom: -6, backgroundColor: R.sari };
          } else {
            tx = 5; ty = 5;
          }
        } else {
          if (pressed) { tx = 5; ty = 5; }
          golge = { left: 5, top: 5, right: -5, bottom: -5, backgroundColor: 'rgba(255,253,245,0.2)' };
        }
        return (
          <>
            {golge && <View pointerEvents="none" style={[st.golge, golge]} />}
            <View
              style={[
                st.navIc,
                genis && st.navIcGenis,
                {
                  backgroundColor: aktif ? n.renk : R.krem,
                  borderColor: aktif ? R.siyah : R.krem,
                  transform: [{ translateX: tx }, { translateY: ty }],
                },
              ]}
            >
              <Ikon ad={n.ikon} boyut={genis ? 34 : 22} kalin={n.kalin} />
              {(genis || etiketli) && (
                <T
                  style={[st.navYazi, genis && { fontSize: 24 }]}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.75}
                >
                  {n.yazi}
                </T>
              )}
            </View>
          </>
        );
      }}
    </Pressable>
  );
}

/** Yedekleme butonları: genişte sol menüde (krem kenarlı), telefonda başlık çubuğunda (siyah kenarlı) */
function YedekButonlari({ genis, disaAktar, iceAc, disaMesgul }) {
  const yedekBtn = (bg, ikonAd, yazi, onPress, disabled) => (
    <BrutalBtn
      bg={bg}
      off={genis ? 4 : 3}
      kenarK={genis ? 4 : 3}
      golge={genis ? R.krem : R.siyah}
      kenar={genis ? R.krem : R.siyah}
      disabled={disabled}
      onPress={onPress}
      accessibilityLabel={yazi}
      icStyle={genis ? st.yedekIcGenis : st.yedekIc}
    >
      <Ikon ad={ikonAd} boyut={genis ? 18 : 16} kalin />
      {genis && <T style={[st.btnYazi, st.kucukYazi, { flexShrink: 1, lineHeight: 17 }]}>{yazi}</T>}
    </BrutalBtn>
  );
  return (
    <View style={genis ? st.yedekGenis : st.yedek} accessibilityLabel="Yedekleme">
      {yedekBtn(R.turuncu, 'indir', 'Yedekle (Dışa Aktar)', disaAktar, disaMesgul)}
      {yedekBtn(R.mavi, 'yukle', 'Yedeği Yükle (İçe Aktar)', iceAc, false)}
    </View>
  );
}

function Kenar({ genis, etiketli, gorunum, sec, disaAktar, iceAc, disaMesgul }) {
  return (
    <View style={genis ? st.kenarGenis : st.kenar}>
      {genis && (
        <View style={{ transform: [{ rotate: '-3deg' }], marginBottom: 16 }}>
          <Kutu off={6} golge={R.sari} bg={R.pembe} icStyle={{ padding: 16 }}>
            <T style={st.h1}>ARŞİVİM</T>
            <T style={st.logoAltYazi}>filmler, diziler, kitaplar</T>
          </Kutu>
        </View>
      )}
      <View style={genis ? st.navGenis : st.nav} accessibilityLabel="Ana menü">
        {NAV.map((n) => (
          <NavBtn key={n.view} n={n} aktif={gorunum === n.view} genis={genis} etiketli={etiketli} onPress={() => sec(n.view)} />
        ))}
      </View>
      {genis && <YedekButonlari genis disaAktar={disaAktar} iceAc={iceAc} disaMesgul={disaMesgul} />}
      {genis && <T style={st.kenarNot}>Veriler bu cihazda saklanır.</T>}
    </View>
  );
}

// ============================================================
//  KAYAN ŞERİT (Marquee) — iki özdeş grup, -1 grup kaydırınca kesintisiz
// ============================================================
function Marquee() {
  const [grupW, setGrupW] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!grupW) return undefined;
    x.setValue(0);
    const a = Animated.loop(Animated.timing(x, { toValue: -grupW, duration: 28000, easing: Easing.linear, useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [grupW, x]);
  const grup = (anahtar, olc) => (
    <View key={anahtar} style={st.marqueeGrup} onLayout={olc ? (e) => setGrupW(e.nativeEvent.layout.width) : undefined}>
      {Array.from({ length: 4 }).map((_, r) =>
        MARQUEE_METNI.map((m, i) => (
          <T key={`${r}-${i}`} style={st.marqueeYazi} numberOfLines={1}>{m}</T>
        ))
      )}
    </View>
  );
  return (
    <View style={st.marquee} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <ScrollView horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false} contentContainerStyle={{ alignItems: 'center' }}>
        <Animated.View style={[st.marqueeIzi, { transform: [{ translateX: x }] }]}>
          {grup('a', true)}
          {grup('b', false)}
        </Animated.View>
      </ScrollView>
    </View>
  );
}

// ============================================================
//  NEREDEN İZLENİR? — ARKA PLANDA YENİLEME
// ============================================================
async function platformlariArkaplandaYenile(liste, setKayitlar) {
  const simdi = Date.now();
  const adaylar = liste.filter(
    (k) => k.tur !== 'Kitap' && (!k.platformTarihi || simdi - k.platformTarihi > PLATFORM_YENILEME_MS)
  );
  for (const aday of adaylar) {
    const sonuc = await api.platformYenile(aday.id);
    if (!sonuc.ok) break; // API anahtarı yok / internet yok: kalanları deneme
    if (sonuc.data.atlandi) continue;
    // Yalnızca platform alanları birleştirilir (araya giren düzenlemeler ezilmez)
    const { id, tmdbId, tmdbTur, platformlar, izleLink, platformTarihi } = sonuc.data;
    setKayitlar((l) => l.map((k) => (k.id === id ? { ...k, tmdbId, tmdbTur, platformlar, izleLink, platformTarihi } : k)));
    await bekle(300); // TMDB'yi art arda isteklerle yormamak için
  }
}

// ============================================================
//  UYGULAMA
// ============================================================
export default function App() {
  const { width: ekranW, height: ekranH } = useWindowDimensions();
  const genis = ekranW >= 768;
  const sm = ekranW >= 640;
  const lg = ekranW >= 1024;
  const etiketli = ekranW >= 340;

  const [kayitlar, setKayitlar] = useState([]);
  const [arama, setArama] = useState('');
  const [filtre, setFiltre] = useState('Hepsi');
  const [siralama, setSiralama] = useState('tarih');
  const [durumFiltre, setDurumFiltre] = useState('');
  const [gorunum, setGorunum] = useState('arsiv');
  const [istatAnahtar, setIstatAnahtar] = useState(0);
  const [duzenlenen, setDuzenlenen] = useState(null);
  const [duzenAnahtar, setDuzenAnahtar] = useState(0);
  const [video, setVideo] = useState(null);
  const [detayId, setDetayId] = useState(null);
  const [iceAktarAcik, setIceAktarAcik] = useState(false);
  const [disaMesgul, setDisaMesgul] = useState(false);
  const [listeW, setListeW] = useState(0);
  const [toastlar, setToastlar] = useState([]);

  // Toast sistemi
  useEffect(() => {
    toastGoster = (mesaj, tur) =>
      setToastlar((l) => [...l, { id: ++toastSayac, mesaj, tur }].slice(-MAX_TOAST));
    return () => { toastGoster = () => {}; };
  }, []);
  const toastKaldir = useCallback((id) => setToastlar((l) => l.filter((t) => t.id !== id)), []);

  // Kayıtları yükle + platformları arka planda yenile
  useEffect(() => {
    (async () => {
      const sonuc = await api.listele();
      let liste = [];
      if (sonuc.ok) liste = sonuc.data;
      else showToast(sonuc.error || 'Veriler yüklenemedi.', 'error');
      setKayitlar(liste);
      platformlariArkaplandaYenile(liste, setKayitlar);
    })();
  }, []);

  // Görünüm geçiş animasyonu
  const gecis = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    gecis.setValue(0);
    Animated.timing(gecis, { toValue: 1, duration: 300, easing: Easing.out(Easing.ease), useNativeDriver: true }).start();
  }, [gorunum, gecis]);
  const gecisStil = {
    opacity: gecis,
    transform: [{ translateX: gecis.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] }) }],
  };

  const gorunumDegistir = (ad) => {
    setGorunum(ad);
    if (ad === 'istatistik') setIstatAnahtar((n) => n + 1);
  };

  // ---------- Arşiv: filtre + sıralama ----------
  const sonuc = useMemo(() => {
    const q = trKucuk(arama.trim());
    const sirala = (() => {
      switch (siralama) {
        case 'yil': return (a, b) => b.yil - a.yil;
        case 'puan': return (a, b) => (b.puan || 0) - (a.puan || 0) || b.eklenmeTarihi - a.eklenmeTarihi;
        case 'alfabetik': return (a, b) => String(a.ad).localeCompare(String(b.ad), 'tr');
        default: return (a, b) => b.eklenmeTarihi - a.eklenmeTarihi;
      }
    })();
    return kayitlar
      .filter((k) => filtre === 'Hepsi' || k.tur === filtre)
      .filter((k) => durumFiltre === '' || k.durum === durumFiltre)
      .filter((k) => trKucuk(k.ad).includes(q))
      .sort(sirala);
  }, [kayitlar, arama, filtre, durumFiltre, siralama]);

  const filtreleriTemizle = () => { setArama(''); setFiltre('Hepsi'); setDurumFiltre(''); };

  // ---------- Kart eylemleri ----------
  const kayitSil = async (id) => {
    const s = await api.sil(id);
    if (!s.ok) { showToast(s.error || 'Silinemedi.', 'error'); return false; }
    showToast('Kayıt silindi.', 'success');
    return true;
  };
  const kayitSilindi = useCallback((id) => setKayitlar((l) => l.filter((k) => k.id !== id)), []);

  const modalAc = (id) => {
    const k = kayitlar.find((x) => x.id === id);
    if (!k) { showToast('Kayıt bulunamadı.', 'error'); return; }
    setDuzenlenen(k);
    setDuzenAnahtar((n) => n + 1);
  };

  /** Hızlı durum değiştirme: ekranda anında değişir, kayıt arka planda güncellenir */
  const durumDegistir = async (k, yeniDurum) => {
    if (!DURUMLAR.includes(yeniDurum) || k.durum === yeniDurum) return;
    const eskiDurum = k.durum;
    setKayitlar((l) => l.map((x) => (x.id === k.id ? { ...x, durum: yeniDurum } : x)));
    const s = await api.guncelle({
      id: k.id,
      tur: k.tur,
      ad: k.ad,
      yil: k.yil,
      durum: yeniDurum,
      gorselUrl: k.gorselUrl || '',
      aciklama: k.aciklama || '',
      puan: Number(k.puan) || 0,
    });
    if (!s.ok) {
      // Geri al
      setKayitlar((l) => l.map((x) => (x.id === k.id ? { ...x, durum: eskiDurum } : x)));
      showToast(s.error || 'Durum güncellenemedi.', 'error');
      return;
    }
    setKayitlar((l) => l.map((x) => (x.id === s.data.id ? s.data : x)));
    showToast(`"${s.data.ad}" → ${yeniDurum}`, 'success');
  };

  const platformAc = async (kayitId, platformId) => {
    const s = await api.platformAc({ id: kayitId, platformId });
    if (!s.ok) showToast(s.error || 'Bağlantı açılamadı.', 'error');
  };

  // ---------- Yedekleme ----------
  const yedekDisaAktar = async () => {
    setDisaMesgul(true);
    try {
      const s = await api.exportData();
      if (!s.ok) throw new Error(s.error);
      if (s.data.iptal) return;
      showToast(`Yedek kaydedildi (${s.data.adet} kayıt).`, 'success');
    } catch (err) {
      showToast(err.message || 'Yedek alınamadı.', 'error');
    } finally {
      setDisaMesgul(false);
    }
  };

  const yedekIceAktar = async (metin) => {
    const c = await api.yedekCoz(metin);
    if (!c.ok) { showToast(c.error || 'Yedek yüklenemedi.', 'error'); return false; }
    const onay = await new Promise((res) => {
      Alert.alert(
        'Yedeği yükle',
        `Mevcut ${kayitlar.length} kaydın yerine yedekteki ${c.data.kayitlar.length} kayıt yüklenecek. Devam edilsin mi?`,
        [
          { text: 'İptal', style: 'cancel', onPress: () => res(false) },
          { text: 'Yükle', style: 'destructive', onPress: () => res(true) },
        ],
        { cancelable: true, onDismiss: () => res(false) }
      );
    });
    if (!onay) return false;
    const s = await api.importData(c.data.kayitlar);
    if (!s.ok) { showToast(s.error || 'Yedek yüklenemedi.', 'error'); return false; }
    setKayitlar(s.data.kayitlar);
    setIceAktarAcik(false);
    if (gorunum === 'istatistik') setIstatAnahtar((n) => n + 1);
    showToast(`Yedek başarıyla yüklendi! ${s.data.adet} kayıt aktarıldı.`, 'success');
    if (c.data.atlanan > 0) showToast(`${c.data.atlanan} geçersiz kayıt atlandı.`, 'warning');
    return true;
  };

  // ---------- Kart ızgarası (en az 26rem = 416px sütunlar) ----------
  const GRID_ARALIK = 16;
  const sutun = Math.max(1, Math.floor((listeW + GRID_ARALIK) / (416 + GRID_ARALIK)));
  const kartW = listeW ? (listeW - GRID_ARALIK * (sutun - 1)) / sutun : 0;
  const kartSatir = kartW - 8 >= 416;

  const detayKayit = detayId == null ? null : kayitlar.find((k) => k.id === detayId) || null;
  const modalAcik = Boolean(duzenlenen || video || iceAktarAcik || detayKayit);
  const modalToast = <ToastAlani toastlar={toastlar} kaldir={toastKaldir} alt={76} />;

  // Düzenleme ve fragman pencereleri: detay açıksa onun İÇİNDE (üstünde) açılır
  const ustModaller = (
    <>
      {duzenlenen && (
        <DuzenleModal
          key={duzenAnahtar}
          kayit={duzenlenen}
          sm={sm}
          kapat={() => setDuzenlenen(null)}
          kaydedildi={(k) => {
            setKayitlar((l) => l.map((x) => (x.id === k.id ? k : x)));
            setDuzenlenen(null);
          }}
          toastKatmani={modalToast}
        />
      )}
      {video && (
        <VideoModal kayit={video} kapat={() => setVideo(null)} ekranW={ekranW} ekranH={ekranH} toastKatmani={modalToast} />
      )}
    </>
  );

  // ---------- Görünümler ----------
  const arsivGorunumu = (
    <View>
      <View style={[st.arsivUst, lg && st.arsivUstLg]}>
        <View>
          <T style={[st.h2, genis && st.h2Genis]}>Arşiv</T>
          <T style={st.sayac}>{`${sonuc.length} / ${kayitlar.length} kayıt gösteriliyor`}</T>
        </View>
        <View style={[st.kontroller, sm && st.kontrollerSm, lg && { marginLeft: 'auto', maxWidth: 896, flex: 1 }]}>
          <BrutalInput
            style={sm ? { flexGrow: 1, flexBasis: 192, minWidth: 192 } : null}
            value={arama}
            onChangeText={setArama}
            placeholder="Ada göre ara..."
            autoCorrect={false}
            returnKeyType="search"
            clearButtonMode="while-editing"
          />
          <Secici
            deger={durumFiltre}
            secenekler={DURUM_FILTRE_SECENEK}
            degistir={setDurumFiltre}
            bg={R.pembe}
            etiket="Durum filtresi"
            style={sm ? { width: 208 } : null}
          />
          <Secici
            deger={siralama}
            secenekler={SIRALAMA_SECENEK}
            degistir={setSiralama}
            bg={R.cam}
            etiket="Sıralama"
            style={sm ? { width: 256 } : null}
          />
        </View>
      </View>

      <View style={st.filtreler}>
        {['Hepsi', 'Film', 'Dizi', 'Kitap'].map((f) => {
          const aktif = filtre === f;
          return (
            <BrutalBtn
              key={f}
              bg={aktif ? (TUR_BILGI[f] ? TUR_BILGI[f].bg : R.sari) : R.beyaz}
              aktifOfset={aktif ? 4 : 0}
              onPress={() => setFiltre(f)}
              accessibilityLabel={f}
            >
              <T style={[st.btnYazi, st.kucukYazi]}>{f}</T>
            </BrutalBtn>
          );
        })}
      </View>

      {sonuc.length === 0 ? (
        <BosDurum aramaVar={kayitlar.length > 0} ekle={() => gorunumDegistir('ekle')} temizle={filtreleriTemizle} />
      ) : (
        <View style={st.kartListesi} onLayout={(e) => setListeW(e.nativeEvent.layout.width)}>
          {sonuc.map((k) => (
            <View key={String(k.id)} style={{ width: kartW || '100%' }}>
              <Kart
                k={k}
                satir={kartSatir}
                onAc={setDetayId}
                onDurum={durumDegistir}
                onDuzenle={modalAc}
                onSil={kayitSil}
                onSilindi={kayitSilindi}
                onFragman={(x) => { if (x.trailerKey) setVideo(x); }}
                onPlatform={platformAc}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );

  const anaIcerik = (
    <View style={[st.main, genis && st.mainGenis]}>
      <Animated.View style={gorunum === 'arsiv' ? gecisStil : st.gizli}>{arsivGorunumu}</Animated.View>
      <Animated.View style={gorunum === 'ekle' ? gecisStil : st.gizli}>
        <EkleGorunum
          aktif={gorunum === 'ekle'}
          genis={genis}
          sm={sm}
          eklendi={(k) => setKayitlar((l) => [...l, k])}
        />
      </Animated.View>
      <Animated.View style={gorunum === 'istatistik' ? gecisStil : st.gizli}>
        {gorunum === 'istatistik' && <IstatistikGorunum key={istatAnahtar} kayitlar={kayitlar} genis={genis} lg={lg} />}
      </Animated.View>
    </View>
  );

  const kenar = (
    <Kenar
      genis={genis}
      etiketli={etiketli}
      gorunum={gorunum}
      sec={gorunumDegistir}
      disaAktar={yedekDisaAktar}
      iceAc={() => setIceAktarAcik(true)}
      disaMesgul={disaMesgul}
    />
  );

  return (
    <View style={st.kok}>
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />
      <View style={{ height: Platform.OS === 'android' ? StatusBar.currentHeight || 0 : 0, backgroundColor: R.cam }} />
      <SafeAreaView style={{ flex: 0, backgroundColor: R.cam }} />

      {/* Özel başlık çubuğu */}
      <View style={st.baslikCubugu}>
        <View style={st.baslikSol}>
          <Kutu off={2} kenarK={3} bg={R.pembe} icStyle={st.logoKare}>
            <Ikon ad="arsiv" boyut={16} kalin />
          </Kutu>
          <T style={st.logoYazi}>ARŞİVİM</T>
          {sm && <T style={st.logoAlt} numberOfLines={1}>Kişisel Kültür Arşivi</T>}
        </View>
        {!genis && (
          <View style={{ paddingRight: 9 }}>
            <YedekButonlari
              genis={false}
              disaAktar={yedekDisaAktar}
              iceAc={() => setIceAktarAcik(true)}
              disaMesgul={disaMesgul}
            />
          </View>
        )}
      </View>

      <SafeAreaView style={{ flex: 1, backgroundColor: R.siyah }}>
        <View style={st.icerikAlani}>
          <NoktaDeseni />
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            {genis ? (
              <View style={{ flex: 1, flexDirection: 'row' }}>
                {kenar}
                <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">{anaIcerik}</ScrollView>
              </View>
            ) : (
              <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
                {kenar}
                {anaIcerik}
              </ScrollView>
            )}
          </KeyboardAvoidingView>
          {!modalAcik && <ToastAlani toastlar={toastlar} kaldir={toastKaldir} alt={16} />}
        </View>
        <Marquee />
      </SafeAreaView>

      {detayKayit ? (
        <DetayModal
          kayit={detayKayit}
          kapat={() => setDetayId(null)}
          onDurum={durumDegistir}
          onDuzenle={modalAc}
          onSil={async (id) => {
            const ok = await kayitSil(id);
            if (ok) { setDetayId(null); kayitSilindi(id); }
            return ok;
          }}
          onFragman={(x) => { if (x.trailerKey) setVideo(x); }}
          onPlatform={platformAc}
          ekranH={ekranH}
          genis={genis}
          icModaller={ustModaller}
          toastKatmani={duzenlenen || video ? null : modalToast}
        />
      ) : (
        ustModaller
      )}
      {iceAktarAcik && (
        <IceAktarModal kapat={() => setIceAktarAcik(false)} yukle={yedekIceAktar} toastKatmani={modalToast} />
      )}
    </View>
  );
}

// ============================================================
//  STİLLER (Tailwind + style.css karşılıkları)
// ============================================================
const st = StyleSheet.create({
  t: { color: R.siyah },
  gizli: { display: 'none' },
  golge: { position: 'absolute' },

  kok: { flex: 1, backgroundColor: R.sari },
  icerikAlani: { flex: 1, backgroundColor: R.sari, overflow: 'hidden' },

  // Başlık çubuğu
  baslikCubugu: {
    height: 44,
    backgroundColor: R.cam,
    borderBottomWidth: 4,
    borderColor: R.siyah,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 70,
  },
  baslikSol: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, minWidth: 0, flex: 1 },
  logoKare: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  logoYazi: { fontWeight: '900', fontSize: 18, letterSpacing: -0.9 },
  logoAlt: { fontSize: 12, fontWeight: '700', opacity: 0.7, flexShrink: 1 },

  // Butonlar
  btnIc: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 9.6,
    paddingHorizontal: 19.2,
  },
  btnYazi: { fontWeight: '900', fontSize: 16 },
  kucukYazi: { fontSize: 14 },
  kucukBtnIc: { paddingVertical: 4, paddingHorizontal: 12 },

  // Girdiler
  input: {
    borderWidth: 4,
    borderColor: R.siyah,
    paddingVertical: 12,
    paddingHorizontal: 16,
    fontWeight: '800',
    fontSize: 16,
    color: R.siyah,
  },
  inputCok: { minHeight: 128, textAlignVertical: 'top' },
  seciciIc: { justifyContent: 'space-between', paddingVertical: 12, paddingHorizontal: 16 },
  seciciYazi: { fontWeight: '800', fontSize: 16, flexShrink: 1 },
  seciciSecenek: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 4,
    borderColor: R.siyah,
  },
  seciciSecenekYazi: { fontWeight: '900', fontSize: 16 },

  // Modal
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  modalKutuDis: { width: '100%', maxWidth: 576, maxHeight: '90%' },
  modalUst: {
    borderBottomWidth: 4,
    borderColor: R.siyah,
    paddingHorizontal: 20,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  modalBaslik: { fontSize: 24, fontWeight: '900' },
  modalGovde: { padding: 20, gap: 20 },

  // Kenar / üst menü
  kenar: { backgroundColor: R.siyah, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  kenarGenis: { width: 288, backgroundColor: R.siyah, padding: 20, flexDirection: 'column', gap: 16 },
  nav: { flex: 1, flexDirection: 'row', gap: 3 },
  navGenis: { flexDirection: 'column', gap: 16, paddingRight: 10 },
  // Telefonda ikon üstte, yazı altta (üç sekme tek satıra sığsın)
  navIc: {
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderWidth: 4,
  },
  navIcGenis: { flexDirection: 'row', justifyContent: 'flex-start', gap: 9.6, paddingVertical: 16, paddingHorizontal: 19.2 },
  navYazi: { fontWeight: '900', fontSize: 15 },
  yedek: { flexDirection: 'row', gap: 5, flexShrink: 0, alignItems: 'center', marginTop: 3 },
  yedekGenis: { flexDirection: 'column', gap: 8, marginTop: 'auto' },
  yedekIc: { paddingVertical: 3, paddingHorizontal: 9 },
  yedekIcGenis: { justifyContent: 'flex-start', paddingVertical: 9.6, paddingHorizontal: 12 },
  kenarNot: { color: R.sari, fontSize: 12, fontWeight: '700' },
  h1: { fontSize: 36, fontWeight: '900', letterSpacing: -1.8, lineHeight: 38 },
  logoAltYazi: { fontSize: 12, fontWeight: '700', marginTop: 4 },

  // Ana içerik
  main: { padding: 16, paddingBottom: 32 },
  mainGenis: { padding: 40 },
  h2: { fontSize: 48, fontWeight: '900', letterSpacing: -2.4, lineHeight: 52 },
  h2Genis: { fontSize: 72, letterSpacing: -3.6, lineHeight: 76 },
  sayac: { fontWeight: '700', marginTop: 8, fontSize: 16 },
  arsivUst: { flexDirection: 'column', gap: 16, marginBottom: 24 },
  arsivUstLg: { flexDirection: 'row', alignItems: 'flex-end' },
  kontroller: { flexDirection: 'column', gap: 11 },
  kontrollerSm: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start' },
  filtreler: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 32 },
  kartListesi: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },

  // Kart
  afisKutu: { position: 'relative', flexShrink: 0, backgroundColor: R.siyah, overflow: 'hidden', borderColor: R.siyah },
  afisKutuSutun: { width: '100%', height: 340, borderBottomWidth: 4 },
  afisKutuSatir: { width: 160, minHeight: 240, borderRightWidth: 4 },
  afisYedek: { alignItems: 'center', justifyContent: 'center', gap: 6.4 },
  afisYedekEtiket: { backgroundColor: R.siyah, paddingHorizontal: 8, paddingVertical: 1.6 },
  afisYedekYazi: { color: R.sari, fontSize: 11.2, fontWeight: '900' },
  turEtiketKonum: { position: 'absolute', top: 8, left: 8 },
  turEtiket: { flexDirection: 'row', alignItems: 'center', gap: 5.6, paddingHorizontal: 8, paddingVertical: 1.6 },
  turEtiketYazi: { fontWeight: '900', fontSize: 12.8 },
  govde: { padding: 16, gap: 8, flex: 1, minWidth: 0 },
  kartBaslik: { fontSize: 22, fontWeight: '900', lineHeight: 26 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  etiket: { borderWidth: 4, borderColor: R.siyah, paddingHorizontal: 8, paddingVertical: 2 },
  durumBtnIc: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 4,
    borderColor: R.siyah,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  durumNokta: { width: 18, height: 18, borderWidth: 3, borderColor: R.siyah },
  devami: { fontSize: 13, fontWeight: '900', opacity: 0.6 },

  // Detay ekranı
  detayGovde: { padding: 20, gap: 14 },
  detayBaslik: { fontSize: 32, fontWeight: '900', letterSpacing: -1.2, lineHeight: 36 },
  detayIpucu: { fontSize: 12, fontWeight: '700', opacity: 0.6, marginTop: -6 },
  detayBolum: { gap: 8 },
  detayBolumBaslik: { fontSize: 18, fontWeight: '900' },
  detayAciklama: { fontSize: 16, fontWeight: '500', lineHeight: 24 },
  detayLink: { fontSize: 14, fontWeight: '900', textDecorationLine: 'underline' },
  videoHataEtiket: { backgroundColor: R.siyah, paddingHorizontal: 12, paddingVertical: 6 },
  videoHataYazi: { color: R.sari, fontWeight: '900', fontSize: 14, textAlign: 'center' },
  etiketYazi: { fontWeight: '900', fontSize: 14 },
  yildizlar: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  puansiz: { fontSize: 14, fontWeight: '700', opacity: 0.6, marginLeft: 4 },
  aciklama: { fontWeight: '500', fontSize: 14, lineHeight: 19.6 },
  kartAlt: { borderTopWidth: 4, borderColor: R.siyah, padding: 16, gap: 8 },
  kartButonlar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  platformBaslik: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  platformBaslikYazi: { fontSize: 12, fontWeight: '900', letterSpacing: 0.6 },
  platformSatir: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  platformIc: { paddingVertical: 4.8, paddingHorizontal: 11.2, gap: 6.4 },
  platformYazi: { fontWeight: '700', fontSize: 13.6, lineHeight: 15 },

  // Boş durum
  bosDis: { alignItems: 'center', paddingVertical: 40 },
  bosIkonKutu: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center' },
  bosBaslik: { fontSize: 36, fontWeight: '900', letterSpacing: -1.8, marginBottom: 8, textAlign: 'center' },
  bosMetin: { fontWeight: '700', marginBottom: 24, textAlign: 'center', fontSize: 16 },

  // Form
  form: { padding: 20, gap: 24 },
  formGenis: { padding: 32 },
  etiketBaslik: { fontWeight: '900', fontSize: 20, marginBottom: 12 },
  etiketBaslikK: { fontWeight: '900', fontSize: 18, marginBottom: 8 },
  turSatir: { flexDirection: 'row', gap: 7 },
  turSecIc: { paddingVertical: 12.8, paddingHorizontal: 4 },
  yildizSecSatir: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4 },
  yildizBtnIc: { paddingVertical: 5.6, paddingHorizontal: 8 },
  yildizEtiket: { fontWeight: '900', marginLeft: 4, fontSize: 16 },
  ipucu: { fontSize: 12, fontWeight: '700', marginTop: 12, opacity: 0.7 },
  fragmanRozet: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 4,
    borderColor: R.siyah,
    backgroundColor: R.sari,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginTop: 12,
  },
  rozetYazi: { fontSize: 14, fontWeight: '900' },
  ikiliSatir: { flexDirection: 'column', gap: 19 },

  // İstatistik
  istatIc: { padding: 20 },
  istatBaslik: { fontSize: 24, fontWeight: '900', marginBottom: 16 },
  toplamIc: { padding: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  toplamBaslik: { fontSize: 24, fontWeight: '900', flexShrink: 1 },
  toplamSayi: { fontSize: 60, fontWeight: '900', letterSpacing: -3, lineHeight: 64 },
  cubukUst: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  cubukYazi: { fontWeight: '900', fontSize: 16 },
  cubukZemin: { height: 32, backgroundColor: R.beyaz, borderWidth: 4, borderColor: R.siyah, overflow: 'hidden' },
  cubukDolgu: { height: '100%', borderColor: R.siyah },

  // Fragman
  videoUst: {
    backgroundColor: R.sari,
    borderBottomWidth: 4,
    borderColor: R.siyah,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  videoBaslik: { fontSize: 20, fontWeight: '900', flexShrink: 1 },
  videoAlani: { width: '100%', aspectRatio: 16 / 9, backgroundColor: R.siyah, overflow: 'hidden' },
  videoOynat: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  videoOynatKutu: { width: 84, height: 84, alignItems: 'center', justifyContent: 'center' },

  // Toast
  toastAlani: { position: 'absolute', right: 16, left: 16, gap: 6, alignItems: 'flex-end', zIndex: 60 },
  toastIc: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9.6,
    paddingTop: 12.8,
    paddingHorizontal: 19.2,
    paddingBottom: 17.6,
    overflow: 'hidden',
  },
  toastYazi: { fontWeight: '700', fontSize: 15, flexShrink: 1 },
  toastCubuk: { position: 'absolute', left: 0, bottom: 0, height: 6, backgroundColor: R.siyah },

  // Marquee
  marquee: {
    height: 60,
    backgroundColor: R.siyah,
    borderTopWidth: 4,
    borderColor: R.pembe,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  marqueeIzi: { flexDirection: 'row' },
  marqueeGrup: { flexDirection: 'row', flexShrink: 0 },
  marqueeYazi: { color: R.sari, fontWeight: '900', fontSize: 24, letterSpacing: 0.96, paddingRight: 40, flexShrink: 0 },
});