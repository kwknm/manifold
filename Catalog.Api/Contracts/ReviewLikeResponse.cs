namespace Catalog.Api.Contracts;

public sealed record ReviewLikeResponse(int LikesCount, bool IsLikedByMe);
