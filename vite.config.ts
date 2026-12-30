import {defineConfig} from 'vite'

export default defineConfig({
  server:{watch:{ignored:['**/.cache/**','**/release/**','**/output/**','**/tmp/**','**/desktop/**']}},
  build:{
    target:'es2022',
    rollupOptions:{output:{manualChunks:{'ui-runtime':['react','react-dom','react-dom/client','scheduler'],'archive':['fflate']}}}
  }
})
