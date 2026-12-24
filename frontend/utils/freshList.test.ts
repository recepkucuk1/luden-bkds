import { nextTick, ref } from 'vue';
import { describe, expect, it } from 'vitest';
import { useFreshList } from './freshList';

/** Kartın yaptığını taklit eder: açılır/kapanır, sürümü değişir, sunucudan liste ister. */
function card() {
  const isOpen = ref(false);
  const version = ref('1:a');
  let server: () => Promise<string[]> = async () => ['14:14'];
  let requests = 0;
  const list = useFreshList({
    isOpen: () => isOpen.value,
    version: () => version.value,
    fetchItems: () => {
      requests++;
      return server();
    },
  });
  const settle = async () => {
    await nextTick();
    await new Promise((r) => setTimeout(r));
  };
  return {
    list, isOpen, version, settle,
    requests: () => requests,
    serve: (fn: () => Promise<string[]>) => { server = fn; },
  };
}

describe('kartın hareket listesi', () => {
  it('kart kapalıyken istek atmaz, açılınca yükler', async () => {
    const c = card();
    c.version.value = '2:b';
    await c.settle();
    expect(c.requests()).toBe(0);
    c.isOpen.value = true;
    await c.settle();
    expect(c.list.items.value).toEqual(['14:14']);
  });

  it('kart açıkken yeni okuma gelince liste kendiliğinden yenilenir', async () => {
    const c = card();
    c.isOpen.value = true;
    await c.settle();
    c.serve(async () => ['15:44', '14:14']);
    c.version.value = '2:b';
    await c.settle();
    expect(c.list.items.value).toEqual(['15:44', '14:14']);
  });

  it('yenilenirken eski liste ekranda kalır, yükleniyor görünümüne dönmez', async () => {
    const c = card();
    c.isOpen.value = true;
    await c.settle();
    c.serve(() => new Promise(() => {}));
    c.version.value = '2:b';
    await c.settle();
    expect(c.requests()).toBe(2);
    expect(c.list.loading.value).toBe(false);
    expect(c.list.items.value).toEqual(['14:14']);
  });

  it('kapalıyken gelen okuma bir sonraki açılışta görünür', async () => {
    const c = card();
    c.isOpen.value = true;
    await c.settle();
    c.isOpen.value = false;
    c.serve(async () => ['15:44', '14:14']);
    c.version.value = '2:b';
    await c.settle();
    c.isOpen.value = true;
    await c.settle();
    expect(c.list.items.value).toEqual(['15:44', '14:14']);
  });

  it('değişen bir şey yoksa kapatıp açmak yeniden istek atmaz', async () => {
    const c = card();
    for (const open of [true, false, true]) {
      c.isOpen.value = open;
      await c.settle();
    }
    expect(c.requests()).toBe(1);
  });

  it('geç gelen eski cevap yeni listenin üstüne yazmaz', async () => {
    const c = card();
    let answerOld!: (v: string[]) => void;
    c.serve(() => new Promise((r) => { answerOld = r; }));
    c.isOpen.value = true;
    await c.settle();
    c.serve(async () => ['15:44', '14:14']);
    c.version.value = '2:b';
    await c.settle();
    answerOld(['14:14']);
    await c.settle();
    expect(c.list.items.value).toEqual(['15:44', '14:14']);
  });

  it('istek başarısızsa hata verir; tekrar deneyince yüklenir', async () => {
    const c = card();
    c.serve(async () => { throw new Error('kopuk'); });
    c.isOpen.value = true;
    await c.settle();
    expect(c.list.failed.value).toBe(true);
    expect(c.list.loading.value).toBe(false);
    c.serve(async () => ['14:14']);
    await c.list.load();
    expect(c.list.failed.value).toBe(false);
    expect(c.list.items.value).toEqual(['14:14']);
  });
});
