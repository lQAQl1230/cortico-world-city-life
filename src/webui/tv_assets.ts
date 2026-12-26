/** Static 80 × 56 emblems from the City Life panel. */
function consoleArt(label:string,body:string) {
  const img=document.createElement('img');
  img.alt=label;
  img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 56" fill="none">'+body+'</svg>');
  return img;
}
export const consoles = {
    // Nintendo Switch style: coral-red left Joy-Con, neon-blue right Joy-Con, dark tablet between.
    ns: ()=>consoleArt("Nintendo Switch",
      '<ellipse cx="40" cy="51.8" rx="27" ry="2.6" fill="#000" opacity=".22"/>' +
      // Left Joy-Con (coral red): stick on top, directional buttons below.
      '<rect x="9" y="7" width="13" height="41" rx="6.5" fill="#e60012"/>' +
      '<rect x="10.6" y="8.6" width="3.4" height="37.8" rx="1.7" fill="#fff" opacity=".16"/>' +
      '<circle cx="16.4" cy="18.6" r="3.4" fill="#262b36"/>' +
      '<circle cx="16.4" cy="18.6" r="1.4" fill="#3c4352"/>' +
      '<circle cx="16.4" cy="29.4" r="1.5" fill="#262b36"/>' +
      '<circle cx="16.4" cy="35.6" r="1.5" fill="#262b36"/>' +
      '<circle cx="13.3" cy="32.5" r="1.5" fill="#262b36"/>' +
      '<circle cx="19.5" cy="32.5" r="1.5" fill="#262b36"/>' +
      '<rect x="14.8" y="41.4" width="3.2" height="1.4" rx=".7" fill="#262b36"/>' +
      // Tablet body + dark glass screen + diagonal sheen.
      '<rect x="24" y="7" width="32" height="41" rx="5" fill="#1b202b"/>' +
      '<rect x="27" y="10" width="26" height="35" rx="3" fill="#0c1220"/>' +
      '<path d="M27 13a3 3 0 0 1 3-3h9L27 22z" fill="#fff" opacity=".08"/>' +
      '<rect x="34.5" y="45.2" width="11" height="1.6" rx=".8" fill="#2c3342"/>' +
      // Right Joy-Con (neon blue): ABXY cluster on top, stick below.
      '<rect x="58" y="7" width="13" height="41" rx="6.5" fill="#00c3e3"/>' +
      '<rect x="59.6" y="8.6" width="3.4" height="37.8" rx="1.7" fill="#fff" opacity=".2"/>' +
      '<circle cx="64.6" cy="29.2" r="3.4" fill="#262b36"/>' +
      '<circle cx="64.6" cy="29.2" r="1.4" fill="#3c4352"/>' +
      '<circle cx="64.6" cy="15.6" r="1.5" fill="#262b36"/>' +
      '<circle cx="64.6" cy="21.6" r="1.5" fill="#262b36"/>' +
      '<circle cx="61.6" cy="18.6" r="1.5" fill="#262b36"/>' +
      '<circle cx="67.6" cy="18.6" r="1.5" fill="#262b36"/>' +
      '<circle cx="64.6" cy="42.6" r="1.6" fill="#262b36"/>'
    ),

    // PlayStation 5 style: two curved white wings, matte black core, glowing blue light strip.
    ps: ()=>consoleArt("PlayStation 5",
      '<ellipse cx="40" cy="51.6" rx="25" ry="2.6" fill="#000" opacity=".24"/>' +
      '<ellipse cx="40" cy="28.5" rx="15" ry="21" fill="#0070d1" opacity=".16"/>' +
      // Left white wing + cool edge shading.
      '<path d="M35 4.2C23 6.4 12.5 15.8 12.5 28.8c0 10.8 6.9 18 17.9 21.8l3.4-5.8c-7.4-2.8-11.2-8.2-11.2-15.6 0-9.4 5-17.6 14-20.8z" fill="#f5f8fc"/>' +
      '<path d="M35 4.2C23 6.4 12.5 15.8 12.5 28.8c0 10.8 6.9 18 17.9 21.8l.8-1.4c-10.6-3.8-16.8-10.8-16.8-20.4 0-12.2 9.6-21 21-23.4z" fill="#d5dfec"/>' +
      // Right white wing + cool edge shading.
      '<path d="M45 4.2C57 6.4 67.5 15.8 67.5 28.8c0 10.8-6.9 18-17.9 21.8l-3.4-5.8c7.4-2.8 11.2-8.2 11.2-15.6 0-9.4-5-17.6-14-20.8z" fill="#e8eef6"/>' +
      '<path d="M45 4.2C57 6.4 67.5 15.8 67.5 28.8c0 10.8-6.9 18-17.9 21.8l-.8-1.4c10.6-3.8 16.8-10.8 16.8-20.4 0-12.2-9.6-21-21-23.4z" fill="#c9d4e3"/>' +
      // Matte black core.
      '<rect x="31.5" y="6.5" width="17" height="43" rx="6" fill="#11151d"/>' +
      '<rect x="34" y="8.2" width="12" height="2.4" rx="1.2" fill="#fff" opacity=".07"/>' +
      // Glowing PlayStation-blue light strip.
      '<rect x="37.4" y="10" width="5.2" height="27" rx="2.6" fill="#0070d1" opacity=".5"/>' +
      '<rect x="39.2" y="11.5" width="1.6" height="24" rx=".8" fill="#5ea8ff"/>' +
      '<rect x="39.6" y="13" width=".8" height="15" rx=".4" fill="#d6ecff"/>' +
      // Tiny face-button glyphs: triangle, circle, cross, square.
      '<path d="M35.4 39.9l1.5 2.6h-3z" stroke="#8ea3be" stroke-width=".8" stroke-linejoin="round"/>' +
      '<circle cx="39" cy="41.2" r="1.35" stroke="#8ea3be" stroke-width=".8"/>' +
      '<path d="M41.5 40.1l2.2 2.2M43.7 40.1l-2.2 2.2" stroke="#8ea3be" stroke-width=".8" stroke-linecap="round"/>' +
      '<rect x="44.6" y="40" width="2.4" height="2.4" rx=".4" stroke="#8ea3be" stroke-width=".8"/>'
    ),

    // Xbox Series X style: matte black monolith, glowing neon-green top vent, subtle X emblem.
    xbox: ()=>consoleArt("Xbox Series X",
      '<ellipse cx="40" cy="51" rx="22" ry="2.6" fill="#000" opacity=".24"/>' +
      '<ellipse cx="39" cy="48.6" rx="15" ry="2" fill="#107c10" opacity=".4"/>' +
      // Top cap with glowing vent.
      '<rect x="25.5" y="4.6" width="27" height="11.6" rx="4.6" fill="#1c212a"/>' +
      '<ellipse cx="39" cy="9.6" rx="10.2" ry="3.1" fill="#107c10" opacity=".75"/>' +
      '<ellipse cx="39" cy="9.6" rx="7.6" ry="2" fill="#52d14a" opacity=".95"/>' +
      '<ellipse cx="39" cy="9.6" rx="4.6" ry="1" fill="#d8ffd2"/>' +
      '<path d="M32.2 9.6h13.6M34.4 8.2h9.2M34.4 11h9.2" stroke="#0c2a0c" stroke-width=".8" stroke-linecap="round" opacity=".55"/>' +
      // Neon-green seam between cap and body.
      '<rect x="26.5" y="15.6" width="25" height="2.6" rx="1.3" fill="#107c10" opacity=".45"/>' +
      '<rect x="27.5" y="16.4" width="23" height="1" rx=".5" fill="#52d14a"/>' +
      // Matte black monolith body.
      '<rect x="25.5" y="17.6" width="27" height="30.4" rx="3.8" fill="#14171d"/>' +
      '<rect x="26.2" y="18.4" width="1.6" height="28.8" rx=".8" fill="#fff" opacity=".09"/>' +
      '<rect x="50.4" y="18.8" width="1.4" height="28" rx=".7" fill="#000" opacity=".5"/>' +
      // Subtle X emblem.
      '<circle cx="39" cy="31.4" r="8.2" fill="#0c0f14" stroke="#2d3542" stroke-width=".9"/>' +
      '<circle cx="39" cy="31.4" r="8.2" stroke="#52d14a" stroke-width=".9" opacity=".35"/>' +
      '<path d="M35.1 27.4c2.7 2.9 5.2 5.7 7.8 8.6M42.9 27.4c-2.7 2.9-5.2 5.7-7.8 8.6" stroke="#e2f6e0" stroke-width="2.1" stroke-linecap="round"/>' +
      // Power LED.
      '<circle cx="48" cy="44" r="2.8" fill="#52d14a" opacity=".25"/>' +
      '<circle cx="48" cy="44" r="1.25" fill="#52d14a"/>'
    )
  };
