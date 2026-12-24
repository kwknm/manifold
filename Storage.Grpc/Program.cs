using Shared.Extensions;
using Storage.Grpc.Bootstrap;
using Storage.Grpc.Database;
using Storage.Grpc.Extensions;

var builder = WebApplication.CreateBuilder(args);

builder.Services.RegisterOptions();
builder.AddDatabase();
builder.Services.AddGrpc();
builder.AddSeaweedFsClient();
builder.Services.AddSingleton<StorageBootstrap>();

var app = builder.Build();

app.ApplyMigrations<StorageDbContext>();

await app.Services.GetRequiredService<StorageBootstrap>()
    .RunAsync(app.Lifetime.ApplicationStopping);

app.MapGrpcServices();

app.Run();