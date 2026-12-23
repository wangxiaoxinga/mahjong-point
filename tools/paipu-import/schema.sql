CREATE DATABASE IF NOT EXISTS mahjong_corpus_v1 CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE mahjong_corpus_v1;

CREATE TABLE IF NOT EXISTS corpus_meta (
    meta_key VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY COMMENT '元数据键；owner=导入器所有权，contract=数据合同，database_description=库说明',
    meta_value JSON NOT NULL COMMENT 'JSON 元数据值；contract 说明解析器和引擎版本、整场舍弃原则、验证边界及练习数据合同'
) ENGINE=InnoDB COMMENT='牌谱库元数据：导入器所有权、版本与验证合同；不存储数据库密码';

CREATE TABLE IF NOT EXISTS rule_profiles (
    id TINYINT UNSIGNED PRIMARY KEY COMMENT '规则配置主键；当前 1=雀魂王座间，2=天凤凤凰桌',
    profile_key VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE COMMENT '稳定规则标识；包含平台、四人对局及配置版本，不应以当前网页默认规则覆盖',
    engine_version VARCHAR(32) CHARACTER SET ascii NOT NULL COMMENT '生成计算结果使用的 @kobalab/majiang-core 版本；当前 1.4.1',
    parser_version VARCHAR(64) CHARACTER SET ascii NOT NULL COMMENT '事件重放及数据转换器版本；用于追踪字段推导和规则适配行为',
    engine_rule JSON NOT NULL COMMENT '引擎原生规则 JSON；键为日文规则名，含特殊双倍役满、役满复合、包牌等开关',
    settlement_policy JSON NOT NULL COMMENT '平台结算策略 JSON：priorityHonba/priorityRiichiPot 为多响优先分配；liability 为包牌；quizExcluded 为普通题池排除场景'
) ENGINE=InnoDB COMMENT='平台规则快照：区分王座间和天凤的特殊双倍役满、包牌及多响结算；重算必须携带规则';

CREATE TABLE IF NOT EXISTS datasets (
    id TINYINT UNSIGNED PRIMARY KEY COMMENT '自建数据集编号，1 至 255，导入后固定',
    dataset_key VARCHAR(96) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE COMMENT '来源数据集唯一标识，例如 majsoul-local-2026，末尾四位为年份',
    rule_profile_id TINYINT UNSIGNED NOT NULL COMMENT '关联 rule_profiles.id；本数据集采用的原平台算点与结算规则',
    archive_path VARCHAR(512) NOT NULL COMMENT '来源归档文件名，仅用于本机追溯',
    archive_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '完整源 TAR 字节的 SHA-256 小写十六进制；续传前检查源文件未变化',
    archive_bytes BIGINT UNSIGNED NOT NULL COMMENT '完整源 TAR 大小，单位字节',
    expected_games INT UNSIGNED NOT NULL COMMENT '源 TAR 预先清点的对局成员总数；完成时必须等于 processed_games',
    checkpoint_offset BIGINT UNSIGNED NOT NULL DEFAULT 0 COMMENT '下一待处理 TAR 头部的绝对字节偏移；不是成员编号；只在批次事务提交时推进',
    processed_games INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '已提交处理数，包含保留和舍弃；应等于 accepted_games + rejected_games',
    accepted_games INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '已完整验证并保留的对局数量；对应 games 行数',
    rejected_games INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '因任一异常或未支持情形整场舍弃的数量；只有最小审计记录，无业务原文隔离库',
    accepted_rounds INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '保留对局中的局数量；连庄重复的东一局等也分别计数，对应 rounds 行数',
    accepted_wins INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '保留胡牌事件数量；多响每位赢家分别计数，对应 wins 行数',
    eligible_questions INT UNSIGNED NOT NULL DEFAULT 0 COMMENT '当前普通练习候选数量；对应 quiz_eligible=1，暂不含包牌和多响',
    rejection_counts JSON NOT NULL COMMENT 'JSON 对象：首个触发的舍弃原因代码到对局数量的映射；各项合计为 rejected_games',
    status VARCHAR(24) CHARACTER SET ascii NOT NULL COMMENT '导入状态：ready=待导入或试导入暂停，running=进行中，complete=全部成员处理完成',
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT '最近一次更新数据集统计或状态的时间；TIMESTAMP 内部按 UTC 保存，显示受会话时区影响',
    FOREIGN KEY (rule_profile_id) REFERENCES rule_profiles(id)
) ENGINE=InnoDB COMMENT='源数据集清单及事务断点：源 TAR 哈希固定；业务数据和已处理计数在同一事务提交';

CREATE TABLE IF NOT EXISTS games (
    id BIGINT UNSIGNED PRIMARY KEY COMMENT '对局主键 = dataset_id × 1000000000 + 源 TAR 内对局序号；序号从 1 开始，舍弃会留下间隙',
    dataset_id TINYINT UNSIGNED NOT NULL COMMENT '关联 datasets.id，确定源数据集与平台规则',
    source_file VARCHAR(192) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '源 TAR 成员的文件名，不含目录；与 dataset_id 联合唯一',
    source_sha256 CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT 'original_compressed 原始压缩字节的 SHA-256；不是解压或重新序列化 JSON 的哈希',
    archive_header_offset BIGINT UNSIGNED NOT NULL COMMENT '该成员在源 TAR 中的文件头起始字节偏移；用于审计定位',
    compression_layers JSON NOT NULL COMMENT '按解压顺序记录的 JSON 数组，如 [zstd,gzip]；原样字节可能存在多层压缩',
    original_compressed LONGBLOB NOT NULL COMMENT '源 TAR 成员的原样压缩字节，非 TAR 整包；按 compression_layers 解压得到完整 MJAI JSONL，含他家暗手，不可直接下发练习前端',
    initial_header JSON NOT NULL COMMENT '原始 start_game 事件 JSON；保留来源中的玩家与对局头信息，字段依源数据而定',
    event_count INT UNSIGNED NOT NULL COMMENT '完整解压 JSONL 的事件行数，包含 start_game/end_game；源行号均以此序列为准',
    round_count SMALLINT UNSIGNED NOT NULL COMMENT '本场保留局数，包含连庄局；对应 rounds 中该 game_id 的行数',
    win_count SMALLINT UNSIGNED NOT NULL COMMENT '本场胡牌事件数量；多响分别计数，对应 wins 中该 game_id 的行数',
    UNIQUE KEY uq_source (dataset_id, source_file),
    FOREIGN KEY (dataset_id) REFERENCES datasets(id)
) ENGINE=InnoDB COMMENT='通过验证的完整对局；原始压缩成员逐字节保留，可恢复全部 MJAI JSONL；被舍弃对局不入此表';

CREATE TABLE IF NOT EXISTS rounds (
    id BIGINT UNSIGNED PRIMARY KEY COMMENT '局主键 = game_id × 1000 + round_sequence；与 wins.id 属于不同表的独立编号空间',
    game_id BIGINT UNSIGNED NOT NULL COMMENT '关联 games.id，所属完整对局',
    round_sequence SMALLINT UNSIGNED NOT NULL COMMENT '本对局内局的顺序号，从 1 开始；不是东一到南四的局号，连庄也递增',
    start_line INT UNSIGNED NOT NULL COMMENT '原始解压 JSONL 中 start_kyoku 事件行号，从 1 开始',
    end_line INT UNSIGNED NOT NULL COMMENT '原始解压 JSONL 中 end_kyoku 事件行号，从 1 开始，包含该结束行',
    initial_event JSON NOT NULL COMMENT '原始 start_kyoku JSON：bakaze=场风，kyoku=局号，honba=本场，kyotaku=供托根数，oya=庄家原始座位，scores=四家点数，tehais=四家起手，dora_marker=初始宝牌指示牌',
    final_scores JSON NOT NULL COMMENT '局结束四家点数 JSON 数组，原始座位顺序 0..3，单位点；已扣立直并应用和牌或流局增减，不含仍在桌面的供托',
    remaining_riichi_sticks SMALLINT UNSIGNED NOT NULL COMMENT '局结束仍在桌面的立直供托根数，每根 1000 点；与 final_scores 合计守恒为 100000 点',
    end_type VARCHAR(16) CHARACTER SET ascii NOT NULL COMMENT '本局结算类型：hora=和牌，ryukyoku=流局；多响仍为同一局',
    win_count TINYINT UNSIGNED NOT NULL COMMENT '本局胡牌事件数量；流局为 0，多响可大于 1',
    UNIQUE KEY uq_game_round (game_id, round_sequence),
    FOREIGN KEY (game_id) REFERENCES games(id)
) ENGINE=InnoDB COMMENT='对局内逐局记录：初始四家手牌、局结束分数及供托；每局通过分数守恒与下局衔接校验';

CREATE TABLE IF NOT EXISTS wins (
    id BIGINT UNSIGNED PRIMARY KEY COMMENT '胡牌主键 = game_id × 1000 + 本场胡牌顺序号；顺序号从 1 开始，不是局号',
    game_id BIGINT UNSIGNED NOT NULL COMMENT '关联 games.id，所属完整对局',
    round_id BIGINT UNSIGNED NOT NULL COMMENT '关联 rounds.id，所属局；多响的多条胡牌共用一局',
    rule_profile_id TINYINT UNSIGNED NOT NULL COMMENT '关联 rule_profiles.id；验证必须使用此平台配置，不能统一套用网页默认双倍役满规则',
    source_line INT UNSIGNED NOT NULL COMMENT '原始解压 JSONL 中 hora 事件的行号，从 1 开始；与 game_id 联合唯一',
    winner TINYINT UNSIGNED NOT NULL COMMENT '赢家原始座位编号 0..3；不是自风编号，东家由本局 oya 决定',
    target TINYINT UNSIGNED NOT NULL COMMENT '原始支付来源座位 0..3；荣和为放铳者，自摸时等于 winner',
    win_type ENUM('ron','tsumo') NOT NULL COMMENT '和牌方式：ron=荣和，tsumo=自摸',
    actual_honba SMALLINT UNSIGNED NOT NULL COMMENT '本局实际本场数；每本场总加点 300，注意多响并非每位赢家都分配本场',
    effective_honba SMALLINT UNSIGNED NOT NULL COMMENT '本次胡牌实际获分配的本场数；多响非优先赢家为 0；用于独立调用引擎',
    allocated_riichi_sticks SMALLINT UNSIGNED NOT NULL COMMENT '本次胡牌实际分配到的供托根数，每根 1000 点；多响仅优先赢家取得，不能重复计入',
    winning_tile VARCHAR(2) CHARACTER SET ascii NOT NULL COMMENT '引擎两字符和牌编码：m/p/s 为万筒索，0 为赤五；z1..z7 为东南西北白发中',
    source_hora JSON NOT NULL COMMENT '原始 hora 事件 JSON；保留 actor/target/deltas/ura_markers 等源字段，不补造源符番役',
    expected_deltas JSON NOT NULL COMMENT '原始四家支付增减 JSON 数组，原始座位 0..3，单位点；正数收入、负数支付，含本场及已分配供托，数组和应为 allocated_riichi_sticks × 1000',
    source_fu SMALLINT UNSIGNED NULL COMMENT '独立来源给出的符数；当前源 MJAI 没有此字段，始终 NULL，严禁用引擎计算值冒充原始答案',
    source_han SMALLINT UNSIGNED NULL COMMENT '独立来源给出的番数；当前源 MJAI 没有此字段，始终 NULL，不能由支付唯一反推',
    source_yaku JSON NULL COMMENT '独立来源给出的役种 JSON；当前源 MJAI 没有此字段，始终 NULL，与 computed_yaku 严格区分',
    engine_input JSON NOT NULL COMMENT '可直接调用 Majiang.Util.hule 的 JSON：shoupai=规范手牌和带来源方向的副露，rongpai=荣和牌及方向或自摸 NULL，param=完整规则、风位、条件、宝牌、本场供托',
    engine_core_result JSON NOT NULL COMMENT '平台规则下适配前的引擎输出 JSON：deltas=已转为原始座位的支付，fu/han/yakuman/yaku/points 为计算结果，params 为特殊和牌条件；非独立真值',
    platform_settlement JSON NOT NULL COMMENT '平台结算 JSON：deltas=适配后的原始座位支付，应逐项等于 expected_deltas；adapter=NULL 表示无额外适配，天凤包牌另标适配器',
    computed_fu SMALLINT UNSIGNED NULL COMMENT '当前版本引擎计算的符数，不是独立标准答案；役满通常为 NULL',
    computed_han SMALLINT UNSIGNED NULL COMMENT '当前版本引擎计算的普通番数，含宝牌；役满通常为 NULL，役满倍数另见 computed_yakuman',
    computed_yakuman TINYINT UNSIGNED NOT NULL COMMENT '引擎计算的役满倍数；0=非役满，1=单役满，2=双倍或复合两倍等；不是普通番数',
    computed_points INT UNSIGNED NOT NULL COMMENT '引擎计算的和牌本体收入点数，不含本场及供托；不是符 × 2 的幂所定义的基本点',
    computed_yaku JSON NOT NULL COMMENT '引擎计算役种 JSON 数组；name=日文役名，fanshu=番数或星号役满表示，baojia=包牌者相对赢家的方向（若有）；不是源独立役种答案',
    question_input JSON NOT NULL COMMENT '与 src/types.ts 的 HandInput 对应的练习输入 JSON：暗手、独立和牌、副露、风位、指示牌、条件、本场供托及规则；不含判题答案，出题仍须由服务端白名单返回',
    question_tags JSON NOT NULL COMMENT '练习筛选标签 JSON 数组：ron/tsumo、open/closed、riichi/double_riichi、ippatsu、rinshan、chankan、haidi、heavenly、simultaneous、pao、yakuman 等',
    quiz_eligible BOOLEAN NOT NULL COMMENT '普通练习题候选标志：1=可候选，0=暂排除；当前包牌或多响为 0，不代表其验证数据无效，也不是人工审题通过标志',
    validation_scope VARCHAR(48) CHARACTER SET ascii NOT NULL COMMENT '验证边界标识；当前 payment_vector_and_source_timeline=原始支付向量及分数供托时间线一致，不证明符番役存在独立真值或唯一分解',
    UNIQUE KEY uq_source_win (game_id, source_line),
    KEY idx_quiz (quiz_eligible, rule_profile_id, id),
    KEY idx_score (computed_yakuman, computed_han, computed_fu),
    FOREIGN KEY (game_id) REFERENCES games(id),
    FOREIGN KEY (round_id) REFERENCES rounds(id),
    FOREIGN KEY (rule_profile_id) REFERENCES rule_profiles(id)
) ENGINE=InnoDB COMMENT='逐次胡牌的验证与练习资料：原始支付是独立参照；计算符番役并非来源真值；包牌和多响保留但暂不进普通题池';

CREATE TABLE IF NOT EXISTS rejection_summary (
    dataset_id TINYINT UNSIGNED NOT NULL COMMENT '关联 datasets.id，源数据集；与 source_ordinal 组成主键',
    source_ordinal INT UNSIGNED NOT NULL COMMENT '源 TAR 内对局顺序号，从 1 开始，含保留及舍弃成员；对应对局主键的序号部分',
    source_file VARCHAR(192) CHARACTER SET ascii COLLATE ascii_bin NOT NULL COMMENT '被舍弃的源成员文件名，不含目录；用于定位外部原始文件',
    reason_code VARCHAR(64) CHARACTER SET ascii NOT NULL COMMENT '首次触发的整场舍弃代码，如 SCORE_TRANSITION、INVALID_ROUND_END、SOURCE_SCORE_NONCONSERVATION、INCOMPLETE_WIN、SCORING_INPUT_ERROR；可能是源缺失或解析器未支持，不能一概认定源损坏',
    source_line INT UNSIGNED NULL COMMENT '触发问题的原始解压 JSONL 行号，从 1 开始；无法定位时为 NULL',
    detail VARCHAR(2000) NOT NULL COMMENT '首个问题的诊断摘要，最多截取 1800 个 JavaScript 字符；不是异常原文，后续问题不重复计数',
    PRIMARY KEY (dataset_id, source_ordinal),
    KEY idx_reason (dataset_id, reason_code),
    FOREIGN KEY (dataset_id) REFERENCES datasets(id)
) ENGINE=InnoDB COMMENT='整场舍弃的最小审计记录，仅保存文件名、位置与首个原因；不存异常原文，不进入验证或练习业务表';
