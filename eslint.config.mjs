import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
export default defineConfig([...nextVitals,{rules:{'react-hooks/set-state-in-effect':'off'}},{files:['app/dashboard/page.tsx'],rules:{'react-hooks/immutability':'off','react-hooks/exhaustive-deps':'off'}},globalIgnores(['.next/**','node_modules/**'])]);
