export default function Box(){
  return <svg className="box" viewBox="0 0 340 238" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
    <defs><pattern id="lines" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><path d="M0 0V5" strokeWidth="1"/></pattern></defs>
    <path d="M54 173l116 53 133-56-120-42z" fill="url(#lines)" stroke="none"/>
    <path d="M72 73l104-44 101 43v96l-105 46-100-45z" fill="#ffdfa1"/>
    <path d="M72 73l100 44 105-45-101-43z" fill="#fff3d7"/>
    <path d="M72 73l100 44v97L72 169z" fill="#e9aa64"/>
    <path d="M113 55l100 45v32l24-10V89L137 45z" fill="#ff5628"/>
    <g transform="matrix(1 .44 0 1 88 110)" fill="#fff"><rect width="65" height="43" rx="2"/>
    {[6,10,12,16,21,24,29,32,37,42,45,48,54,57,59].map((x,i)=><path key={x} d={'M'+x+' 6v25'} strokeWidth={i%4===0?3:1.5}/>)}
    <path d="M7 36h17m4 0h4m4 0h20"/></g>
    <path d="M242 168v-17l-5 9m5-9 5 5m8 6v-17l-5 9m5-9 5 5m-24 26 27-12"/>
    <path stroke="#fa5024" strokeWidth="5" d="M44 77V46h30m190 0h31v31M44 154v31h30m190 0h31v-31"/>
    <path d="M30 134h280" stroke="#ff4218" strokeWidth="3"/>
  </svg>
}
