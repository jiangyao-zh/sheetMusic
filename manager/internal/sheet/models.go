package sheet

import (
	"time"
)

type User struct {
	ID           int       `json:"id" gorm:"primaryKey;autoIncrement"`
	Username     string    `json:"username" gorm:"type:varchar(50);not null;unique"`
	PasswordHash string    `json:"-" gorm:"type:varchar(255);not null"`
	CreatedAt    time.Time `json:"created_at" gorm:"autoCreateTime"`
	UpdatedAt    time.Time `json:"updated_at" gorm:"autoUpdateTime"`
}

type Sheet struct {
	ID              int       `json:"id" gorm:"primaryKey;autoIncrement"`
	Title           string    `json:"title" gorm:"type:varchar(255);not null;index:,class:FULLTEXT"`
	FilePath        string    `json:"file_path" gorm:"type:varchar(500);not null"`
	ThumbPath       string    `json:"thumb_path" gorm:"type:varchar(500);not null"`
	BPM             int       `json:"bpm" gorm:"column:bpm;type:int;not null;default:80"`
	BeatNumerator   int       `json:"beat_numerator" gorm:"column:beat_numerator;type:int;not null;default:4"`
	BeatDenominator int       `json:"beat_denominator" gorm:"column:beat_denominator;type:int;not null;default:4"`
	SortOrder       int       `json:"sort_order" gorm:"type:int;not null;default:0;index"`
	UploadUserID    int       `json:"upload_user_id" gorm:"type:int;not null"`
	CreatedAt       time.Time `json:"created_at" gorm:"autoCreateTime"`
	UpdatedAt       time.Time `json:"updated_at" gorm:"autoUpdateTime"`
}

type Response struct {
	Code int         `json:"code"`
	Msg  string      `json:"msg"`
	Data interface{} `json:"data"`
}

type LoginRequest struct {
	Username string `json:"username" binding:"required"`
	Password string `json:"password" binding:"required"`
}

type SortSheetRequest struct {
	SortOrder *int `json:"sort_order" binding:"required,gte=0"`
}

type UpdateSheetRequest struct {
	Title           string `json:"title" binding:"required"`
	BPM             *int   `json:"bpm" binding:"required,gte=20,lte=300"`
	BeatNumerator   *int   `json:"beat_numerator" binding:"required,gte=1,lte=16"`
	BeatDenominator *int   `json:"beat_denominator" binding:"required,gte=1,lte=16"`
}

type UpdateMetronomeRequest struct {
	BPM             *int `json:"bpm" binding:"required,gte=20,lte=300"`
	BeatNumerator   *int `json:"beat_numerator" binding:"required,gte=1,lte=16"`
	BeatDenominator *int `json:"beat_denominator" binding:"required,gte=1,lte=16"`
}

type Work struct {
	ID        int       `json:"id" gorm:"primaryKey;autoIncrement"`
	Title     string    `json:"title" gorm:"type:varchar(255);not null"`
	SortOrder int       `json:"sort_order" gorm:"type:int;not null;default:0;index"`
	CreatedAt time.Time `json:"created_at" gorm:"autoCreateTime"`
	UpdatedAt time.Time `json:"updated_at" gorm:"autoUpdateTime"`
}

type WorkPage struct {
	ID        int `json:"id" gorm:"primaryKey;autoIncrement"`
	WorkID    int `json:"work_id" gorm:"type:int;not null;index;uniqueIndex:uk_work_page"`
	SheetID   int `json:"sheet_id" gorm:"type:int;not null;uniqueIndex"`
	PageIndex int `json:"page_index" gorm:"type:int;not null;default:0;uniqueIndex:uk_work_page"`
}

type Accompaniment struct {
	ID        int       `json:"id" gorm:"primaryKey;autoIncrement"`
	WorkID    int       `json:"work_id" gorm:"type:int;not null;index"`
	Title     string    `json:"title" gorm:"type:varchar(255);not null"`
	FilePath  string    `json:"file_path" gorm:"type:varchar(500);not null"`
	IsDefault bool      `json:"is_default" gorm:"type:tinyint(1);not null;default:0"`
	CreatedAt time.Time `json:"created_at" gorm:"autoCreateTime"`
}

type SaveWorkRequest struct {
	Title    string `json:"title" binding:"required"`
	SheetIDs []int  `json:"sheet_ids" binding:"required,min=1,dive,gt=0"`
}

type AccompanimentExternal struct {
	ID        int    `json:"id"`
	Title     string `json:"title"`
	FileUrl   string `json:"fileUrl"`
	IsDefault bool   `json:"isDefault"`
}

type WorkExternal struct {
	ID             string                  `json:"id"`
	Title          string                  `json:"title"`
	SortOrder      int                     `json:"sortOrder"`
	Pages          []SheetExternal         `json:"pages"`
	Accompaniments []AccompanimentExternal `json:"accompaniments"`
	ScoreVersion   string                  `json:"scoreVersion"`
}

type WorkDetail struct {
	ID             int              `json:"id"`
	Title          string           `json:"title"`
	SortOrder      int              `json:"sort_order"`
	Pages          []*Sheet         `json:"pages"`
	Accompaniments []*Accompaniment `json:"accompaniments"`
}

type SheetExternal struct {
	ID              int       `json:"id"`
	Title           string    `json:"title"`
	ThumbUrl        string    `json:"thumbUrl"`
	BPM             int       `json:"bpm"`
	BeatNumerator   int       `json:"beatNumerator"`
	BeatDenominator int       `json:"beatDenominator"`
	UploadTime      time.Time `json:"uploadTime"`
	UpdatedAt       time.Time `json:"updatedAt"`
}
