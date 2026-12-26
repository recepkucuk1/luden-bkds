/** @type {import('tailwindcss').Config} */

// Renklerin açık/koyu değerleri assets/css/main.css içindeki değişkenlerde.
// Şablonda `dark:` yazmaya gerek yok; ad göreve göre seçilir.
const color = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

export default {
  // 'class' = html element'ine .dark class'ı eklenince aktifleşir.
  // useTheme composable bunu kullanıcı tercihiyle (system/light/dark) yönetiyor;
  // sayfa render'ı öncesi inline script ile uygulanıyor (no flash).
  darkMode: 'class',
  content: [
    './components/**/*.{vue,js,ts}',
    './composables/**/*.{js,ts}',
    './utils/**/*.{js,ts}',
    './layouts/**/*.vue',
    './pages/**/*.vue',
    './app.vue',
  ],
  theme: {
    extend: {
      screens: {
        desk: '900px', // solda menü
        wide: '1200px', // kişi ayrıntısı sağ panelde
      },
      colors: {
        canvas: color('canvas'), // sayfa zemini
        surface: color('surface'), // kart, kontrol
        surface2: color('surface2'), // kartın üstündeki kontrol, boş cetvel
        ink: color('ink'), // asıl yazı
        muted: color('muted'), // ikincil yazı
        line: color('line'), // ayırıcı çizgi
        brand: {
          DEFAULT: color('brand'),
          on: color('brand-on'), // brand zemin üstündeki yazı
          soft: color('brand-soft'),
          ink: color('brand-ink'), // açık zeminde marka renkli yazı
          deep: color('brand-deep'), // iOS durum çubuğu, karşılama ekranı
        },
        warn: { DEFAULT: color('warn'), soft: color('warn-soft') },
        danger: { DEFAULT: color('danger'), soft: color('danger-soft') },
        rest: color('rest'), // çıkmış kişinin cetveli
        // Gün çizelgesi: kazanılan ders sayısı (0-3), personel, "şu an"
        lesson: {
          0: color('lesson-0'),
          1: color('lesson-1'),
          2: color('lesson-2'),
          3: color('lesson-3'),
        },
        staff: color('staff'),
        now: color('now'),
        // Ders 5 dakika içinde dolacak: etiket (zemin, yazı) ve cetvelin dolan bölmesi
        soon: {
          DEFAULT: color('soon'),
          on: color('soon-on'),
          track: color('soon-track'),
          fill: color('soon-fill'),
        },
        // Ay takvimi yoğunluğu ve üstündeki yazı
        heat: {
          1: color('heat-1'),
          2: color('heat-2'),
          3: color('heat-3'),
          4: color('heat-4'),
          'on-low': color('heat-on-low'),
          'on-high': color('heat-on-high'),
        },
      },
      fontFamily: {
        sans: ['"Hanken Grotesk"', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'system-ui', 'sans-serif'],
      },
      fontSize: {
        xs: ['13px', '18px'], // en küçük yazı
        sm: ['15px', '21px'],
        base: ['16px', '23px'],
        lg: ['18px', '24px'],
        xl: ['20px', '26px'],
        '2xl': ['24px', '28px'],
        '3xl': ['30px', '32px'],
      },
      borderRadius: { ctl: '14px', card: '18px' },
      boxShadow: {
        tab: '0 1px 2px rgb(0 0 0 / 0.12)',
        pop: '0 16px 40px rgb(0 0 0 / 0.2)',
      },
    },
  },
};
