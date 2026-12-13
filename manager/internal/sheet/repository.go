package sheet

import (
	"errors"

	"gorm.io/gorm"
)

type Repository interface {
	GetUserByUsername(username string) (*User, error)
	CreateUser(user *User) error
	UpdateUserPasswordHash(id int, passwordHash string) error
	CreateSheet(sheet *Sheet) error
	GetSheets(keyword string) ([]*Sheet, error)
	GetSheetByID(id int) (*Sheet, error)
	UpdateSheetSort(id int, sortOrder int) error
	UpdateSheet(id int, title string, bpm int, beatNumerator int, beatDenominator int) error
	UpdateSheetMetronome(id int, bpm int, beatNumerator int, beatDenominator int) error
	DeleteSheet(id int) error
	CheckTitleExists(title string) (bool, error)
	CreateWork(work *Work) error
	GetWorks() ([]*Work, error)
	GetWorkByID(id int) (*Work, error)
	UpdateWorkTitle(id int, title string, sortOrder int) error
	DeleteWork(id int) error
	ReplaceWorkPages(workID int, sheetIDs []int) error
	ListWorkPages() ([]*WorkPage, error)
	CreateAccompaniment(item *Accompaniment) error
	ListAccompaniments() ([]*Accompaniment, error)
	GetAccompanimentByID(id int) (*Accompaniment, error)
	SetDefaultAccompaniment(workID int, accompanimentID int) error
	DeleteAccompaniment(id int) error
}

type repositoryImpl struct {
	db *gorm.DB
}

func NewRepository(db *gorm.DB) Repository {
	return &repositoryImpl{db: db}
}

func (r *repositoryImpl) GetUserByUsername(username string) (*User, error) {
	var user User
	err := r.db.Where("username = ?", username).First(&user).Error
	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return &user, nil
}

func (r *repositoryImpl) CreateUser(user *User) error {
	return r.db.Create(user).Error
}

func (r *repositoryImpl) UpdateUserPasswordHash(id int, passwordHash string) error {
	return r.db.Model(&User{}).Where("id = ?", id).Update("password_hash", passwordHash).Error
}

func (r *repositoryImpl) CreateSheet(sheet *Sheet) error {
	return r.db.Create(sheet).Error
}

func (r *repositoryImpl) GetSheets(keyword string) ([]*Sheet, error) {
	var sheets []*Sheet
	query := r.db.Model(&Sheet{})
	if keyword != "" {
		query = query.Where("MATCH(title) AGAINST(? IN BOOLEAN MODE)", keyword+"*")
	}
	err := query.Order("sort_order ASC, id DESC").Find(&sheets).Error
	return sheets, err
}

func (r *repositoryImpl) GetSheetByID(id int) (*Sheet, error) {
	var sheet Sheet
	err := r.db.First(&sheet, id).Error
	if err != nil {
		return nil, err
	}
	return &sheet, nil
}

func (r *repositoryImpl) UpdateSheetSort(id int, sortOrder int) error {
	return r.db.Model(&Sheet{}).Where("id = ?", id).Update("sort_order", sortOrder).Error
}

func (r *repositoryImpl) UpdateSheet(id int, title string, bpm int, beatNumerator int, beatDenominator int) error {
	return r.db.Model(&Sheet{}).Where("id = ?", id).Updates(map[string]interface{}{
		"title":            title,
		"bpm":              bpm,
		"beat_numerator":   beatNumerator,
		"beat_denominator": beatDenominator,
	}).Error
}

func (r *repositoryImpl) UpdateSheetMetronome(id int, bpm int, beatNumerator int, beatDenominator int) error {
	return r.db.Model(&Sheet{}).Where("id = ?", id).Updates(map[string]interface{}{
		"bpm":              bpm,
		"beat_numerator":   beatNumerator,
		"beat_denominator": beatDenominator,
	}).Error
}

func (r *repositoryImpl) DeleteSheet(id int) error {
	return r.db.Delete(&Sheet{}, id).Error
}

func (r *repositoryImpl) CheckTitleExists(title string) (bool, error) {
	var count int64
	err := r.db.Model(&Sheet{}).Where("title = ?", title).Count(&count).Error
	return count > 0, err
}

func (r *repositoryImpl) CreateWork(work *Work) error {
	return r.db.Create(work).Error
}

func (r *repositoryImpl) GetWorks() ([]*Work, error) {
	var works []*Work
	err := r.db.Order("sort_order ASC, id ASC").Find(&works).Error
	return works, err
}

func (r *repositoryImpl) GetWorkByID(id int) (*Work, error) {
	var work Work
	err := r.db.First(&work, id).Error
	if err != nil {
		return nil, err
	}
	return &work, nil
}

func (r *repositoryImpl) UpdateWorkTitle(id int, title string, sortOrder int) error {
	return r.db.Model(&Work{}).Where("id = ?", id).Updates(map[string]interface{}{
		"title":      title,
		"sort_order": sortOrder,
	}).Error
}

func (r *repositoryImpl) DeleteWork(id int) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("work_id = ?", id).Delete(&WorkPage{}).Error; err != nil {
			return err
		}
		if err := tx.Where("work_id = ?", id).Delete(&Accompaniment{}).Error; err != nil {
			return err
		}
		return tx.Delete(&Work{}, id).Error
	})
}

func (r *repositoryImpl) ReplaceWorkPages(workID int, sheetIDs []int) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if len(sheetIDs) > 0 {
			if err := tx.Where("sheet_id IN ?", sheetIDs).Delete(&WorkPage{}).Error; err != nil {
				return err
			}
		}
		if err := tx.Where("work_id = ?", workID).Delete(&WorkPage{}).Error; err != nil {
			return err
		}
		for i, sheetID := range sheetIDs {
			page := &WorkPage{WorkID: workID, SheetID: sheetID, PageIndex: i}
			if err := tx.Create(page).Error; err != nil {
				return err
			}
		}
		return nil
	})
}

func (r *repositoryImpl) ListWorkPages() ([]*WorkPage, error) {
	var pages []*WorkPage
	err := r.db.Order("work_id ASC, page_index ASC, id ASC").Find(&pages).Error
	return pages, err
}

func (r *repositoryImpl) CreateAccompaniment(item *Accompaniment) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if item.IsDefault {
			if err := tx.Model(&Accompaniment{}).Where("work_id = ?", item.WorkID).Update("is_default", false).Error; err != nil {
				return err
			}
		}
		return tx.Create(item).Error
	})
}

func (r *repositoryImpl) ListAccompaniments() ([]*Accompaniment, error) {
	var items []*Accompaniment
	err := r.db.Order("work_id ASC, id ASC").Find(&items).Error
	return items, err
}

func (r *repositoryImpl) GetAccompanimentByID(id int) (*Accompaniment, error) {
	var item Accompaniment
	err := r.db.First(&item, id).Error
	if err != nil {
		return nil, err
	}
	return &item, nil
}

func (r *repositoryImpl) SetDefaultAccompaniment(workID int, accompanimentID int) error {
	return r.db.Transaction(func(tx *gorm.DB) error {
		if err := tx.Model(&Accompaniment{}).Where("work_id = ?", workID).Update("is_default", false).Error; err != nil {
			return err
		}
		result := tx.Model(&Accompaniment{}).Where("id = ? AND work_id = ?", accompanimentID, workID).Update("is_default", true)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return errors.New("accompaniment not found")
		}
		return nil
	})
}

func (r *repositoryImpl) DeleteAccompaniment(id int) error {
	return r.db.Delete(&Accompaniment{}, id).Error
}
