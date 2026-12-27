// Pure authoring helpers. No transport or session state.
export const uuid=()=>crypto.randomUUID()
export function validName(s){
 if(!s.trim()||[...s].length>100||/[\\/\p{Cc}\p{Zl}\p{Zp}]/u.test(s)||!s.replace(/[\s\p{Cf}]/gu,''))throw Error('名称应为 1 至 100 个字符，避开斜杠与换行')
 return s.trim()
}
