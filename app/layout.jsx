import '@fontsource-variable/heebo'
import './style.css'
export const metadata={title:'OCD SuperClean · ספירת מלאי',icons:{icon:'/ocd-icon.webp'}}
export const viewport={width:'device-width',initialScale:1,viewportFit:'cover',themeColor:'#faf9f5'}
export default function Layout({children}){return <html lang="he" dir="rtl"><body>{children}</body></html>}
