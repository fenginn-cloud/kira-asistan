import { buildingName, foldSearch } from '@/lib/utils/property';
import type { Contract } from '@/types';
import type { Unit, UnitStatus } from '@/services/repositories/types';

/**
 * Envanterdeki bir dairenin sözleşmelerle birleştirilmiş HÂLİ.
 * effectiveStatus: aktif sözleşme varsa 'occupied', yoksa 'vacant'.
 */
export interface EffectiveUnit {
  id: string; // gerçek unit id ya da 'contract:<id>'
  building: string;
  block: string;
  unitLabel: string;
  effectiveStatus: UnitStatus;
  storedStatus: UnitStatus | null;
  vacantSince: string | null;
  note: string | null;
  hasContract: boolean;
  contractId: string | null;
  synthesized: boolean;
  // Daire detayları (envanterde kayıtlıysa).
  areaM2: number | null;
  layout: string | null;
  balcony: boolean;
  terrace: boolean;
  fixtures: string[];
}

/**
 * Yazıma DUYARSIZ kimlik: boşluk/noktalama silinir, Türkçe + büyük/küçük
 * katlanır, sayılardaki baştaki sıfırlar atılır. Böylece "42 Evler 01",
 * "42EVLER 1", "42evler01" hepsi aynı kimliğe iner. Bloklar/daireler için de
 * aynı mantık ("DREAM REZİDANS D 18" == "DREAM REZİDANS D18").
 */
function normId(...parts: (string | null | undefined)[]): string {
  return foldSearch(parts.map((p) => p ?? '').join(' '))
    .replace(/daire|numara/g, '') // "DAİRE 11" == "11" (yazım gürültüsü)
    .replace(/[^a-z0-9]/g, '')
    .replace(/\d+/g, (m) => String(parseInt(m, 10)));
}

/** Envanter dairesinin yazıma duyarsız kimliği (sözleşmenin locationId'si ile kıyaslanır). */
export function unitKey(un: Pick<Unit, 'building' | 'block' | 'unitLabel'>): string {
  return normId(un.building, un.block, un.unitLabel);
}

/** Bina adını yazıma duyarsız gruplama anahtarı. */
export function buildingKey(name: string): string {
  return foldSearch(name).replace(/[^a-z0-9]/g, '');
}

/**
 * TÜM ekranlarda aynı bina adını göstermek için kanonik ad haritası
 * (buildingKey → görünen ad). Öncelik SÖZLEŞMEDEKİ yazım (kullanıcının
 * girdiği, ör. "42 Evler"); sözleşme yoksa envanterdeki ad. Böylece Mülkler,
 * Analiz ve Envanter aynı ismi gösterir.
 */
export function buildingNameMap(units: Unit[], contracts: Contract[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of contracts) {
    if (c.status !== 'active') continue;
    const nm = buildingName(c.propertyName);
    const k = buildingKey(nm);
    if (k && !m.has(k)) m.set(k, nm);
  }
  for (const u of units) {
    const k = buildingKey(u.building);
    if (k && !m.has(k)) m.set(k, u.building);
  }
  return m;
}

export interface BuildingOccupancy {
  key: string;
  name: string;
  total: number;
  occupied: number;
  vacant: number;
}

export interface InventoryStats {
  byKey: Map<string, BuildingOccupancy>;
  total: number;
  occupied: number;
  vacant: number;
  buildings: number;
}

/**
 * Envanter + sözleşmelerden gerçek doluluk (bina bazında ve genel).
 * Doluluk sözleşme-güdümlü (mergeUnitsWithContracts). Envanterde daire
 * tanımlı olmayan binalar burada yer almaz — çağıran taraf fallback yapar.
 */
export function computeInventoryStats(units: Unit[], contracts: Contract[]): InventoryStats {
  const merged = mergeUnitsWithContracts(units, contracts);
  const names = buildingNameMap(units, contracts);
  const byKey = new Map<string, BuildingOccupancy>();
  for (const u of merged) {
    const k = buildingKey(u.building);
    const g = byKey.get(k);
    const occ = u.effectiveStatus === 'occupied' ? 1 : 0;
    if (g) {
      g.total += 1;
      g.occupied += occ;
      g.vacant += occ ? 0 : 1;
    } else {
      byKey.set(k, {
        key: k,
        name: names.get(k) ?? u.building, // kanonik ad (tüm ekranlarda aynı)
        total: 1,
        occupied: occ,
        vacant: occ ? 0 : 1,
      });
    }
  }
  let total = 0;
  let occupied = 0;
  for (const g of byKey.values()) {
    total += g.total;
    occupied += g.occupied;
  }
  return { byKey, total, occupied, vacant: total - occupied, buildings: byKey.size };
}

/**
 * Bir dairenin (konumun) yazıma duyarsız kimliği. Daire no ayrı alandaysa onu
 * kullan; yoksa mülk adı zaten daireyi içeriyordur (ör. "42 Evler 01").
 * Hem envanter eşleştirmesi hem de çakışma tespiti bunu kullanır.
 */
export function locationId(
  propertyName: string,
  block: string | null | undefined,
  unit: string | null | undefined
): string {
  const u = (unit ?? '').trim();
  if (u) return normId(buildingName(propertyName), block, u);
  return normId(propertyName, block);
}

function contractId(c: Contract): string {
  return locationId(c.propertyName, c.block, c.unit);
}

/** Sözleşmede daire no ayrı yoksa mülk adının sonundaki daire etiketini çıkar. */
export function unitLabelFromName(propertyName: string): string {
  const m = (propertyName ?? '').trim().match(/([A-Za-zÇĞİÖŞÜçğıöşü]?\d+)\s*$/);
  return m?.[1] ?? '';
}

/** Bir sözleşmeye/adaya ait daire kimliği belirlenebiliyor mu (çakışma için). */
export function hasUnitIdentity(
  propertyName: string,
  unit: string | null | undefined
): boolean {
  return !!(unit && unit.trim()) || !!unitLabelFromName(propertyName);
}

/**
 * Envanter (units) + aktif sözleşmeleri birleştirir. Yazma yok; okuma-anında
 * türetme. Yeni sözleşme yapılınca daire otomatik "dolu" olur.
 */
export function mergeUnitsWithContracts(units: Unit[], contracts: Contract[]): EffectiveUnit[] {
  // Önce KALICI bağ (contract.unitId), yoksa yazıma duyarsız metin eşleşmesi.
  // Aynı daireye düşen İKİNCİ aktif sözleşme eskiden haritada eziliyor ve
  // doluluktan düşüyordu (Mülkler'de eksik "dolu"). Artık her aktif sözleşme
  // sayılır: çakışan sözleşme ayrı satır olarak listelenir.
  const contractByUnitId = new Map<string, Contract>();
  const contractByKey = new Map<string, Contract>();
  const extra: Contract[] = [];
  const unitIds = new Set(units.map((u) => u.id));
  const addByKey = (c: Contract) => {
    const k = contractId(c);
    if (contractByKey.has(k)) extra.push(c);
    else contractByKey.set(k, c);
  };
  for (const c of contracts) {
    if (c.status !== 'active') continue;
    if (c.unitId && unitIds.has(c.unitId)) {
      if (contractByUnitId.has(c.unitId)) extra.push(c);
      else contractByUnitId.set(c.unitId, c);
    } else addByKey(c); // bağlı daire silinmişse metin eşleşmesine düş
  }

  const out: EffectiveUnit[] = [];
  const usedKeys = new Set<string>();

  // 1) Kayıtlı envanter daireleri — durum sözleşmeye göre.
  for (const un of units) {
    const k = normId(un.building, un.block, un.unitLabel);
    const c = contractByUnitId.get(un.id) ?? contractByKey.get(k);
    if (c && !contractByUnitId.has(un.id)) usedKeys.add(k);
    out.push({
      id: un.id,
      building: un.building,
      block: un.block,
      unitLabel: un.unitLabel,
      effectiveStatus: c ? 'occupied' : 'vacant',
      storedStatus: un.status,
      vacantSince: un.vacantSince,
      note: un.note,
      hasContract: !!c,
      contractId: c?.id ?? null,
      synthesized: false,
      areaM2: un.areaM2,
      layout: un.layout,
      balcony: un.balcony,
      terrace: un.terrace,
      fixtures: un.fixtures,
    });
  }

  // 2) Envanterde eşleşmeyen (ve çakışan) aktif sözleşmeler → otomatik listelenir.
  const leftovers = [...contractByKey].filter(([k]) => !usedKeys.has(k)).map(([, c]) => c);
  for (const c of [...leftovers, ...extra]) {
    const unit = (c.unit ?? '').trim() || unitLabelFromName(c.propertyName);
    out.push({
      id: `contract:${c.id}`,
      building: buildingName(c.propertyName),
      block: (c.block ?? '').trim(),
      unitLabel: unit,
      effectiveStatus: 'occupied',
      storedStatus: null,
      vacantSince: null,
      note: null,
      hasContract: true,
      contractId: c.id,
      synthesized: true,
      areaM2: null,
      layout: null,
      balcony: false,
      terrace: false,
      fixtures: [],
    });
  }

  return out;
}
