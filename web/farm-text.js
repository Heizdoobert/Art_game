// Chữ của chế độ Farm (docs/farm-mode.md), i18n.js gộm vào STR.
export const FARM_TEXT = {
  vi: {
    modeFarm: 'Nông trại', modeFarmWhy: 'Trồng trọt, tưới tiêu, hái sấy. 4 người cùng tạo nông trại.',
    playFarm: 'Nông trại cùng người lạ', soloFarm: 'Nông trại một mình',
    // Giai đoạn
    phaseFarm: 'Giai đoạn', phaseMorning: 'Sáng', phaseGrowing: 'Trồng', phaseHarvest: 'Thu hoạch', phaseFestival: 'Lễ hội', phaseOver: 'Kết thúc',
    // Mùa
    seasonSpring: 'Xuân', seasonSummer: 'Hạ', seasonFall: 'Thu', seasonWinter: 'Đông',
    // Mùa (keys cho t(season))
    spring: 'Xuân', summer: 'Hạ', fall: 'Thu', winter: 'Đông',
    // Cây trồng
    cropParsnip: 'Cà phơ', cropPotato: 'Khoai lang', cropCauliflower: 'Cầu cải',
    cropTomato: 'Cà chua', cropCorn: 'Ngô', cropMelon: 'Dưa hành',
    cropPumpkin: 'Bí ngô', cropEggplant: 'Cà tím', cropYam: 'Khoai',
    cropWinterRoot: 'Coca', cropSnowYam: 'Khoai tuyết', cropCrocus: 'Crocus',
    'crop.parsnip': 'Cà phơ', 'crop.potato': 'Khoai lang', 'crop.cauliflower': 'Cầu cải',
    'crop.tomato': 'Cà chua', 'crop.corn': 'Ngô', 'crop.melon': 'Dưa hành',
    'crop.pumpkin': 'Bí ngô', 'crop.eggplant': 'Cà tím', 'crop.yam': 'Khoai',
    'crop.winter_root': 'Coca', 'crop.snow_yam': 'Khoai tuyết', 'crop.crocus': 'Crocus',
    // Trạng thái người chơi
    'status.planting': 'đang gieo hạt', 'status.waiting': 'đang chờ', 'status.offline': 'mất kết nối', 'status.left': 'đã rời',
    // Chất lượng
    qualityNormal: 'bình thường', qualitySilver: 'bạc', qualityGold: 'vàng', qualityStar: 'ngôi sao',
    // Hành động
    actionPlant: 'Gieo hạt', actionWater: 'Tưới tiêu', harvest: 'Thu hoạch', actionHarvest: 'Thu hoạch',
    'farm.harvestAll': 'Thu hoạch tất cả',
    // Farm phase names (for data-i18n="farm.phase")
    'farm.phase': 'Giai đoạn',
    'farm.morning': 'Sáng',
    'farm.growing': 'Trồng',
    'farm.harvest': 'Thu hoạch',
    'farm.festival': 'Lễ hội',
    'farm.tileAction': 'Thu hoạch',
    'farm.water': 'Tưới',
    'farm.plant': 'Trồng',
    'farm.delta': 'Cập nhật',
    'farm.players': 'Người chơi',
    'farm.state': 'Trạng thái',
    'farm.tick': 'Tick',
    // Aria-labels
    'farm.grid': 'Lưới nông trại',
    'farm.selectCrop': 'Chọn cây trồng',
    // Thông báo
    announcesSeason: 'Ngày {day}, {season}', announcePhase: 'Giai đoạn: {phase}. Còn {s} giây.',
    tenLeft: 'Còn 10 giây',
    phase: 'Giai đoạn',
    // Thông báo hành động (cho announce())
    announcedWatered: 'Đã tưới', announcedHarvested: 'Đã thu hoạch', announcedEmpty: 'trống',
    announcedCropPlanted: '{crop} đã được gieo hạt', announcedHarvestAll: 'Thu hoạch tất cả',
    announcedTileStatus: '{crop} — {status}{watered}',
    // Lễ hội
    festivalSubmit: 'Nộp cây', festivalResults: 'Kết quả lễ hội', festivalWinner: 'Chiến thắng', festivalPrize: 'phần thưởng',
    // Tile
    tileStatus: '{crop} — giai đoạn {stage}', gridEnter: 'Vào lưới tile. Sử dụng các phím mũi tên để di chuyển.',
    gridExit: 'Rời lưới tile.',
  },
  en: {
    modeFarm: 'Farm', modeFarmWhy: 'Plant crops, water them, harvest points. Team competition.',
    playFarm: 'Play Farm with strangers', soloFarm: 'Play Farm alone',
    // Phases
    phaseFarm: 'Phase', phaseMorning: 'Morning', phaseGrowing: 'Growing', phaseHarvest: 'Harvest', phaseFestival: 'Festival', phaseOver: 'Game Over',
    // Season
    seasonSpring: 'Spring', seasonSummer: 'Summer', seasonFall: 'Fall', seasonWinter: 'Winter',
    // Season (keys cho t(season))
    spring: 'Spring', summer: 'Summer', fall: 'Fall', winter: 'Winter',
    // Crops
    cropParsnip: 'Parsnip', cropPotato: 'Potato', cropCauliflower: 'Cauliflower',
    cropTomato: 'Tomato', cropCorn: 'Corn', cropMelon: 'Melon',
    cropPumpkin: 'Pumpkin', cropEggplant: 'Eggplant', cropYam: 'Yam',
    cropWinterRoot: 'Winter Root', cropSnowYam: 'Snow Yam', cropCrocus: 'Crocus',
    'crop.parsnip': 'Parsnip', 'crop.potato': 'Potato', 'crop.cauliflower': 'Cauliflower',
    'crop.tomato': 'Tomato', 'crop.corn': 'Corn', 'crop.melon': 'Melon',
    'crop.pumpkin': 'Pumpkin', 'crop.eggplant': 'Eggplant', 'crop.yam': 'Yam',
    'crop.winter_root': 'Winter Root', 'crop.snow_yam': 'Snow Yam', 'crop.crocus': 'Crocus',
    // Player statuses
    'status.planting': 'planting', 'status.waiting': 'waiting', 'status.offline': 'offline', 'status.left': 'left',
    // Quality
    qualityNormal: 'normal', qualitySilver: 'silver', qualityGold: 'gold', qualityStar: 'star',
    // Actions
    actionPlant: 'Plant', actionWater: 'Water', harvest: 'Harvest', actionHarvest: 'Harvest',
    'farm.harvestAll': 'Harvest All',
    // Farm phase names
    'farm.phase': 'Phase',
    'farm.morning': 'Morning',
    'farm.growing': 'Growing',
    'farm.harvest': 'Harvest',
    'farm.festival': 'Festival',
    'farm.tileAction': 'Harvest',
    'farm.water': 'Water',
    'farm.plant': 'Plant',
    'farm.delta': 'Update',
    'farm.players': 'Players',
    'farm.state': 'State',
    'farm.tick': 'Tick',
    // Aria-labels
    'farm.grid': 'Farm grid',
    'farm.selectCrop': 'Choose crop',
    // Announcements
    announcesSeason: 'Day {day}, {season}', announcePhase: 'Phase: {phase}. {s} seconds left.',
    tenLeft: '10 seconds left',
    phase: 'Phase',
    // Announcement keys for announce()
    announcedWatered: 'Watered', announcedHarvested: 'Harvested', announcedEmpty: 'Empty',
    announcedCropPlanted: '{crop} planted', announcedHarvestAll: 'Harvest All',
    announcedTileStatus: '{crop} — {status}{watered}',
    // Festival
    festivalSubmit: 'Submit crop', festivalResults: 'Festival results', festivalWinner: 'Winner', festivalPrize: 'prize',
    // Tile
    tileStatus: '{crop} — stage {stage}', gridEnter: 'Entering grid. Use arrow keys to navigate.',
    gridExit: 'Exiting grid.',
  },
};