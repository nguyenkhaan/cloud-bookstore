using backend.src.Models.Enums;

namespace backend.src.Dto.PosDto;

public sealed record PosSeriesPickerResponse(Guid SeriesId, string SeriesName, IReadOnlyList<PosSeriesPickerTitle> Titles);
public sealed record PosSeriesPickerTitle(Guid TitleId, string TitleName, string? VolumeLabel, IReadOnlyList<PosSeriesPickerEdition> Editions);
public sealed record PosSeriesPickerEdition(Guid EditionId, string? Isbn, string? Publisher, short? PublishYear, long CoverPrice, IReadOnlyList<PosSeriesPickerCopy> AvailableCopies);
public sealed record PosSeriesPickerCopy(string CopyBarcode, ConditionGrade ConditionGrade, long SellingPrice);
