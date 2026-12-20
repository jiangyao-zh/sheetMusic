// Package scores contains the reviewed electronic scores shipped with the manager.
package scores

import "embed"

//go:embed sheet-*/*.json sheet-*/*.musicxml sheet-*/*.png work-*/*.json work-*/*.musicxml work-*/*.png
var Assets embed.FS
