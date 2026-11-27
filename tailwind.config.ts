import type { Config } from 'tailwindcss';
export default { content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'], theme: { extend: { colors: { ink: '#192a28', muted: '#72817d', paper: '#f7f8f5', accent: '#c5ed72', line: '#e7eae5' }, boxShadow: { soft: '0 14px 40px rgba(25,42,40,.06)' } } }, plugins: [] } satisfies Config;
