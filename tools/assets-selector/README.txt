Asset Picker (Content Advisor) configuration
============================================

Image fields in Universal Editor use the "AEM Asset Picker Universal Editor"
extension (enabled in Extension Manager). The extension reads its configuration
(delivery repository and Content Advisor filters) from a JSON file stored in the
DAM of the AEM environment being edited:

  /content/dam/iberostar-com/shared-data/jsons/asset-picker.config.json

That path is set as `configUrl` on every image field by
tools/build/apply-custom-asset-picker.mjs during `npm run build:json`.


Files in this folder
--------------------

  _asset-picker.base.json    Shared configuration (tier + filters). Edit filters here.
  _asset-picker.<env>.json   Per-environment delivery repository + reference to the base.
  asset-picker.<env>.json    GENERATED. Git-ignored. This is the file to upload.

  Environment   Delivery repository
  prod          delivery-p179213-e1886188.adobeaemcloud.com
  stage         delivery-p179213-e1886364.adobeaemcloud.com
  qa            delivery-p179213-e1898096.adobeaemcloud.com
  dev           delivery-p179213-e1898042.adobeaemcloud.com


How to change the configuration
-------------------------------

1. Edit _asset-picker.base.json (or _asset-picker.<env>.json for the repository).
2. Generate the files:
     npm run build:json:asset-picker      (also run as part of `npm run build:json`)
3. In each AEM environment, upload the generated tools/assets-selector/asset-picker.<env>.json
   to /content/dam/iberostar-com/shared-data/jsons/ named asset-picker.config.json
   (replace the existing file). Each environment must get its own file, otherwise
   authors will see the delivery repository of another environment.
4. In Universal Editor, close the asset picker and do a full browser reload
   (Cmd+Shift+R) before checking the change: the picker caches its configuration
   while the tab is open.


Notes
-----

- No code deployment is needed to change filters: only the upload in step 3.
- A content copy between environments (e.g. prod -> stage) overwrites the file in
  the target DAM; upload the right asset-picker.<env>.json again afterwards.
- The "Idioma" filter uses jcr:content/metadata/dc:language. It only returns
  results once assets have that property set and are republished to Dynamic Media.
