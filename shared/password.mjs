// Shared policy restored from the supplied project's compiled NewPassword component.
export const passwordHint='Use at least 12 characters and up to 72 UTF-8 bytes. Spaces are allowed.';
export function passwordError(value){
 if(typeof value!=='string'||!value.trim())return 'Enter a new password.';
 if(Array.from(value).length<12)return 'Use at least 12 characters for your new password.';
 if(new TextEncoder().encode(value).length>72)return 'Use at most 72 UTF-8 bytes. Accented letters and emoji can use more than one byte.';
 return '';
}
