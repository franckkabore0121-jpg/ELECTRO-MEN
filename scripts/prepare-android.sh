#!/usr/bin/env bash
set -euo pipefail

# Prépare les icônes Android (classiques + adaptatives), strings.xml et styles safe-area
# pour l'application ELECTRO-MEN générée par Capacitor.
# Usage : bash scripts/prepare-android.sh [chemin_dossier_android]

ANDROID_DIR="${1:-android}"
RES_DIR="${ANDROID_DIR}/app/src/main/res"

if [ -f "public/electromen.jpeg" ]; then
  LOGO_PATH="public/electromen.jpeg"
elif [ -f "public/assets/aistudio/Image_1_397aca35.jpeg" ]; then
  LOGO_PATH="public/assets/aistudio/Image_1_397aca35.jpeg"
else
  echo "Erreur : logo ELECTRO-MEN introuvable (public/electromen.jpeg)." >&2
  exit 1
fi

if ! command -v convert >/dev/null 2>&1; then
  echo "Erreur : ImageMagick (convert) est requis pour générer les icônes Android." >&2
  exit 1
fi

# Échantillonne la couleur de fond exacte du coin supérieur gauche (défaut #0D0D0D)
BG_HEX=$(convert "${LOGO_PATH}[1x1+0+0]" -format "%[hex:u.p{0,0}]" info: 2>/dev/null | cut -c1-6 || true)
if [[ ! "${BG_HEX}" =~ ^[0-9A-Fa-f]{6}$ ]]; then
  BG_HEX="0D0D0D"
fi
BG_COLOR="#${BG_HEX^^}"

echo "Logo source : ${LOGO_PATH} | Couleur de fond : ${BG_COLOR}"

mkdir -p \
  "${RES_DIR}/mipmap-mdpi" \
  "${RES_DIR}/mipmap-hdpi" \
  "${RES_DIR}/mipmap-xhdpi" \
  "${RES_DIR}/mipmap-xxhdpi" \
  "${RES_DIR}/mipmap-xxxhdpi" \
  "${RES_DIR}/mipmap-anydpi-v26" \
  "${RES_DIR}/values" \
  "${RES_DIR}/values-v35"

generate_density() {
  local density="$1"
  local size="$2"
  local fg_size="$3"
  local out_dir="${RES_DIR}/mipmap-${density}"

  local square_logo=$(( size * 88 / 100 ))
  local round_logo=$(( size * 76 / 100 ))
  local fg_logo=$(( fg_size * 68 / 100 ))
  local radius=$(( size / 2 ))

  # Icône classique carrée (fond uni + logo centré)
  convert "${LOGO_PATH}" \
    -auto-orient \
    -resize "${square_logo}x${square_logo}" \
    -background "${BG_COLOR}" \
    -gravity center \
    -extent "${size}x${size}" \
    -alpha off \
    "PNG32:${out_dir}/ic_launcher.png"

  # Icône ronde avec masque circulaire alpha propre
  convert \
    \( "${LOGO_PATH}" -auto-orient -resize "${round_logo}x${round_logo}" -background "${BG_COLOR}" -gravity center -extent "${size}x${size}" \) \
    \( -size "${size}x${size}" xc:black -fill white -draw "circle ${radius},${radius} ${radius},0" \) \
    -alpha off -compose CopyOpacity -composite \
    "PNG32:${out_dir}/ic_launcher_round.png"

  # Calque foreground pour icône adaptative (zone de sécurité 68% sur canevas 108dp)
  convert "${LOGO_PATH}" \
    -auto-orient \
    -resize "${fg_logo}x${fg_logo}" \
    -background "${BG_COLOR}" \
    -gravity center \
    -extent "${fg_size}x${fg_size}" \
    -alpha off \
    "PNG32:${out_dir}/ic_launcher_foreground.png"
}

generate_density "mdpi" 48 108
generate_density "hdpi" 72 162
generate_density "xhdpi" 96 216
generate_density "xxhdpi" 144 324
generate_density "xxxhdpi" 192 432

# Supprime les éventuels vecteurs par défaut de Capacitor pouvant masquer nos PNG
rm -f \
  "${RES_DIR}/drawable/ic_launcher_background.xml" \
  "${RES_DIR}/drawable-v24/ic_launcher_foreground.xml"

cat > "${RES_DIR}/values/ic_launcher_background.xml" <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">${BG_COLOR}</color>
</resources>
EOF

cat > "${RES_DIR}/mipmap-anydpi-v26/ic_launcher.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
EOF

cat > "${RES_DIR}/mipmap-anydpi-v26/ic_launcher_round.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
EOF

# Met à jour values/strings.xml en préservant les éventuelles autres entrées
RES_DIR="${RES_DIR}" python3 - <<'PY'
import os
import xml.etree.ElementTree as ET

res_dir = os.environ["RES_DIR"]
strings_path = os.path.join(res_dir, "values", "strings.xml")

desired = {
    "app_name": "ELECTRO-MEN",
    "title_activity_main": "ELECTRO-MEN",
    "package_name": "com.electromen.app",
    "custom_url_scheme": "com.electromen.app",
}

if os.path.exists(strings_path):
    tree = ET.parse(strings_path)
    root = tree.getroot()
else:
    root = ET.Element("resources")
    tree = ET.ElementTree(root)

existing = {elem.attrib.get("name"): elem for elem in root.findall("string")}
for key, value in desired.items():
    if key in existing:
        existing[key].text = value
    else:
        elem = ET.SubElement(root, "string", {"name": key})
        elem.text = value

ET.indent(tree, space="    ")
tree.write(strings_path, encoding="utf-8", xml_declaration=True)
PY

# Met à jour values/styles.xml pour une barre de statut claire qui ne recouvre pas l'en-tête
RES_DIR="${RES_DIR}" python3 - <<'PY'
import os
import xml.etree.ElementTree as ET

res_dir = os.environ["RES_DIR"]
styles_path = os.path.join(res_dir, "values", "styles.xml")

if os.path.exists(styles_path):
    tree = ET.parse(styles_path)
    root = tree.getroot()
else:
    root = ET.Element("resources")
    tree = ET.ElementTree(root)

def ensure_style(name, parent, items):
    style_elem = None
    for s in root.findall("style"):
        if s.attrib.get("name") == name:
            style_elem = s
            break
    if style_elem is None:
        style_elem = ET.SubElement(root, "style", {"name": name, "parent": parent})
    existing_items = {it.attrib.get("name"): it for it in style_elem.findall("item")}
    for k, v in items.items():
        if k in existing_items:
            existing_items[k].text = v
        else:
            it = ET.SubElement(style_elem, "item", {"name": k})
            it.text = v

ensure_style(
    "AppTheme.NoActionBar",
    "Theme.AppCompat.DayNight.NoActionBar",
    {
        "windowActionBar": "false",
        "windowNoTitle": "true",
        "android:background": "@null",
        "android:statusBarColor": "#FFFFFF",
        "android:windowLightStatusBar": "true",
        "android:fitsSystemWindows": "true",
    },
)

ET.indent(tree, space="    ")
tree.write(styles_path, encoding="utf-8", xml_declaration=True)
PY

# Aligne compileSdkVersion sur 35 si inférieur (ex. défaut 34 de Capacitor 6)
if [ -f "${ANDROID_DIR}/variables.gradle" ]; then
  VARIABLES_GRADLE="${ANDROID_DIR}/variables.gradle" python3 - <<'PY'
import os, re
path = os.environ["VARIABLES_GRADLE"]
with open(path, "r", encoding="utf-8") as f:
    content = f.read()
updated = re.sub(
    r"(compileSdkVersion\s*=\s*)(\d+)",
    lambda m: f"{m.group(1)}{max(int(m.group(2)), 35)}",
    content,
)
if updated != content:
    with open(path, "w", encoding="utf-8") as f:
        f.write(updated)
    print(f"compileSdkVersion aligné sur >= 35 dans {path}")
PY
fi

if [ -f "${ANDROID_DIR}/app/build.gradle" ]; then
  APP_BUILD_GRADLE="${ANDROID_DIR}/app/build.gradle" python3 - <<'PY'
import os, re
path = os.environ["APP_BUILD_GRADLE"]
with open(path, "r", encoding="utf-8") as f:
    content = f.read()
updated = re.sub(
    r"\b(compileSdk(?:Version)?\s*=?\s*)(\d+)\b",
    lambda m: f"{m.group(1)}{max(int(m.group(2)), 35)}",
    content,
)
if updated != content:
    with open(path, "w", encoding="utf-8") as f:
        f.write(updated)
    print(f"compileSdk aligné sur >= 35 dans {path}")
PY
fi

if [ -f "${ANDROID_DIR}/gradle.properties" ]; then
  if ! grep -q '^android\.suppressUnsupportedCompileSdk=' "${ANDROID_DIR}/gradle.properties"; then
    printf '\nandroid.suppressUnsupportedCompileSdk=35\n' >> "${ANDROID_DIR}/gradle.properties"
  fi
fi

# Android 15 (API 35+) : style compatible AndroidX/Capacitor sans attribut non supporté
# (safe-area gérée via fitsSystemWindows + StatusBar.overlaysWebView=false + CSS safe-area-inset-top)
cat > "${RES_DIR}/values-v35/styles.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="AppTheme.NoActionBar" parent="Theme.AppCompat.DayNight.NoActionBar">
        <item name="windowActionBar">false</item>
        <item name="windowNoTitle">true</item>
        <item name="android:background">@null</item>
        <item name="android:statusBarColor">#FFFFFF</item>
        <item name="android:windowLightStatusBar">true</item>
        <item name="android:fitsSystemWindows">true</item>
    </style>
</resources>
EOF

echo "Ressources Android ELECTRO-MEN générées avec succès dans ${RES_DIR}."
